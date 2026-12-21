import { fetchExchangeRates } from '@/lib/currency/frankfurter';
import { MarketDataRepository } from '@/server/repositories/market-data.repository';
import { twelveData } from '@/lib/twelve-data';
import { MarketHttpError, type MarketRequestPolicy } from '@/lib/market-provider-request';
import {
  marketProviderFailure,
  marketProviderFor,
  type MarketRefreshFailure,
} from './scheduled-refresh-policy';
import type { TimeSeriesEntry, MarketDataBatchResult } from '@/lib/types/market-data.types';
import {
  validSeriesValues,
  latestQuoteDate,
  getLatestCloseFromSeries as getLatestClose,
} from '@/lib/types/market-data.types';

import { SCHEDULED_CHECK_INTERVAL_MS } from './refresh-policy';
import { planFxHistory } from './fx-history-policy';

const BATCH_FETCH_CONCURRENCY = 3;

export async function getMarketDataUseCase(symbol: string): Promise<TimeSeriesEntry[]> {
  const normalized = symbol.toUpperCase();
  const cached = validSeriesValues((await MarketDataRepository.findBySymbol(normalized))?.data);
  // Scheduled refresh owns warm data. The web request only handles a cold miss.
  return cached.length ? cached : (await refreshMarketSymbol(normalized, 'cold')).data;
}

export async function getBatchMarketDataUseCase(
  symbols: string[]
): Promise<MarketDataBatchResult[]> {
  const normalized = [...new Set(symbols.map((sym) => sym.toUpperCase()))];
  if (normalized.length === 0) return [];

  const cachedRows = await MarketDataRepository.findBySymbols(normalized);
  const cacheMap = new Map(cachedRows.map((row) => [row.symbol.toUpperCase(), row]));

  const results: MarketDataBatchResult[] = new Array(normalized.length);
  const missing: Array<{ symbol: string; index: number }> = [];

  for (const [index, sym] of normalized.entries()) {
    const cached = cacheMap.get(sym);
    const cachedValues = validSeriesValues(cached?.data);
    if (cachedValues.length) {
      results[index] = {
        symbol: sym,
        data: cachedValues,
        lastUpdated: latestQuoteDate(cachedValues),
      };
      continue;
    }

    missing.push({ symbol: sym, index });
  }

  // Each worker drains the same queue; provider/cache failures remain isolated per symbol.
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(BATCH_FETCH_CONCURRENCY, missing.length) }, async () => {
      while (next < missing.length) {
        const { symbol, index } = missing[next++]!;
        const { data: fetched } = await refreshMarketSymbol(symbol, 'cold');
        results[index] = { symbol, data: fetched, lastUpdated: latestQuoteDate(fetched) };
      }
    })
  );

  return results;
}

export async function getCachedQuotePricesUseCase(
  symbols: string[]
): Promise<Record<string, number>> {
  const records = await MarketDataRepository.findBySymbols(symbols);
  const priceMap: Record<string, number> = {};

  records.forEach((row) => {
    const latestClose = getLatestClose(row.data);
    if (latestClose > 0) {
      priceMap[row.symbol.toUpperCase()] = latestClose;
    }
  });

  return priceMap;
}

export async function refreshMarketSymbol(
  symbol: string,
  reason: 'cold' | 'scheduled',
  options: {
    interval?: string;
    outputsize?: number;
    dryRun?: boolean;
    fxFullHistory?: boolean;
    optionalCatalog?: boolean;
    signal?: AbortSignal;
    beforeTwelveDataRequest?: MarketRequestPolicy['beforeRequest'];
  } = {}
): Promise<
  | { outcome: 'refreshed' | 'skipped'; data: TimeSeriesEntry[] }
  | { outcome: 'failed'; data: TimeSeriesEntry[]; reason: MarketRefreshFailure; catalogGap?: true }
> {
  const failed = (reason: MarketRefreshFailure) => ({
    outcome: 'failed' as const,
    data: [],
    reason,
  });
  const skipped = async () => {
    const cached = await MarketDataRepository.findBySymbol(symbol);
    const data = validSeriesValues(cached?.data);
    if (reason === 'cold') return { outcome: 'skipped' as const, data };
    const checkedAt = Date.parse(cached?.last_checked_at ?? '');
    return data.length &&
      Number.isFinite(checkedAt) &&
      checkedAt >= Date.now() - SCHEDULED_CHECK_INTERVAL_MS
      ? { outcome: 'skipped' as const, data }
      : failed('cache-unverified');
  };
  try {
    const [base = '', quote = ''] = symbol.split('/');
    const isFx = marketProviderFor(symbol) === 'frankfurter';
    const repairFx = reason === 'scheduled' && isFx && options.fxFullHistory === true;
    const optionalCatalog = reason === 'scheduled' && options.optionalCatalog === true && !repairFx;
    const token = options.dryRun
      ? null
      : optionalCatalog
        ? await MarketDataRepository.tryClaimRefresh(symbol, SCHEDULED_CHECK_INTERVAL_MS, true)
        : await MarketDataRepository.tryClaimRefresh(
            symbol,
            repairFx ? 0 : SCHEDULED_CHECK_INTERVAL_MS
          );
    if (!token && !options.dryRun) return repairFx ? failed('cache-unverified') : await skipped();
    // Keep scheduled requests below the persisted 30-second lease, including pacing.
    const budget = reason === 'scheduled' ? (isFx ? 24_000 : 28_000) : 4_500;
    const signal = AbortSignal.any([
      AbortSignal.timeout(budget),
      ...(options.signal ? [options.signal] : []),
    ]);
    // FX has no request pacing: give its historical response more time per attempt.
    const scheduledFx = reason === 'scheduled' && isFx;
    const policy = {
      retries: reason === 'scheduled' && !scheduledFx ? 2 : 1,
      timeoutMs: scheduledFx ? 10_000 : reason === 'scheduled' ? 4_000 : 1_800,
      budgetMs: budget,
      signal,
    };
    const cachedFx = scheduledFx
      ? validSeriesValues((await MarketDataRepository.findBySymbol(symbol))?.data)
      : [];
    let values: TimeSeriesEntry[] = [];
    try {
      if (isFx) {
        // A scheduled lease serializes refreshes; a dry run reads but never claims it.
        const { from, latest } = planFxHistory(new Date(), cachedFx, repairFx);
        values = validSeriesValues(
          (await fetchExchangeRates(base, [quote], undefined, from, policy)).map((row) => ({
            datetime: row.date,
            close: row.rate,
          }))
        ).filter((point) => point.datetime! >= from);
        const newest = latestQuoteDate(values);
        // Equal dates are valid (weekends, holidays, or corrections); a regression is not.
        if (latest && (!newest || newest < latest)) return failed('provider-invalid-response');
      } else {
        const stockPolicy = options.beforeTwelveDataRequest
          ? { ...policy, beforeRequest: options.beforeTwelveDataRequest }
          : policy;
        let seriesNotFound = false;
        try {
          values = validSeriesValues(
            await twelveData.getTimeSeries(
              symbol,
              options.interval ?? '1day',
              options.outputsize ?? 730,
              stockPolicy
            )
          );
        } catch (error) {
          if (!(error instanceof MarketHttpError) || error.status !== 404) throw error;
          seriesNotFound = true;
        }
        if (!values.length) {
          let quote;
          try {
            quote = await twelveData.getQuote(symbol, stockPolicy);
          } catch (error) {
            if (!(
              optionalCatalog &&
              seriesNotFound &&
              error instanceof MarketHttpError &&
              error.status === 404
            ))
              throw error;
            // Do not infer delisting, update freshness, or discard the prior history.
            const cached = await MarketDataRepository.findBySymbol(symbol).catch(() => undefined);
            if (cached === undefined) return failed('cache-error');
            if (validSeriesValues(cached?.data).length) {
              if (token) {
                try {
                  if (!(await MarketDataRepository.backoffCatalogGap(symbol, token)))
                    return failed('cache-unverified');
                } catch {
                  return failed('cache-error');
                }
              }
              return { ...failed('not-found'), catalogGap: true };
            }
            throw error;
          }
          if (quote?.close)
            values = validSeriesValues([{ datetime: quote.datetime, close: quote.close }]);
        }
      }
    } catch (error) {
      return failed(marketProviderFailure(error));
    }
    if (!values.length) return failed('no-usable-data');
    if (!token) return { outcome: 'refreshed', data: values };
    const saved = await MarketDataRepository.completeRefresh(symbol, token, values);
    if (!saved) return repairFx ? failed('cache-unverified') : await skipped();
    return { outcome: 'refreshed', data: validSeriesValues(saved.data) };
  } catch {
    // No provider URL or credentials in logs. The failed lease expires on its own.
    return failed('cache-error');
  }
}
