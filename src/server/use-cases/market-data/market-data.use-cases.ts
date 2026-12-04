import { isCurrency } from '@/lib/currency/types';
import { fetchExchangeRates } from '@/lib/currency/frankfurter';
import { MarketDataRepository } from '@/server/repositories/market-data.repository';
import { twelveData } from '@/lib/twelve-data';
import type { TimeSeriesEntry, MarketDataBatchResult } from '@/lib/types/market-data.types';
import {
  validSeriesValues,
  latestQuoteDate,
  getLatestCloseFromSeries as getLatestClose,
} from '@/lib/types/market-data.types';

const BATCH_FETCH_CONCURRENCY = 3;
const SCHEDULED_CHECK_INTERVAL_MS = 20 * 60 * 60 * 1000;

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
  options: { interval?: string; outputsize?: number; dryRun?: boolean; signal?: AbortSignal } = {}
): Promise<{ outcome: 'refreshed' | 'skipped' | 'failed'; data: TimeSeriesEntry[] }> {
  try {
    const token = options.dryRun
      ? null
      : await MarketDataRepository.tryClaimRefresh(symbol, SCHEDULED_CHECK_INTERVAL_MS);
    if (!token && !options.dryRun)
      return {
        outcome: 'skipped',
        data:
          reason === 'cold'
            ? validSeriesValues((await MarketDataRepository.findBySymbol(symbol))?.data)
            : [],
      };

    const budget = reason === 'scheduled' ? 17_000 : 4_500;
    const signal = AbortSignal.any([
      AbortSignal.timeout(budget),
      ...(options.signal ? [options.signal] : []),
    ]);
    const policy = {
      retries: reason === 'scheduled' ? 2 : 1,
      timeoutMs: reason === 'scheduled' ? 4_000 : 1_800,
      budgetMs: budget,
      signal,
    };
    const [base, quote] = symbol.split('/');
    let values: TimeSeriesEntry[];
    if (isCurrency(base) && isCurrency(quote)) {
      const from = new Date();
      from.setUTCFullYear(from.getUTCFullYear() - 2);
      values = validSeriesValues(
        (
          await fetchExchangeRates(
            base,
            [quote],
            undefined,
            from.toISOString().slice(0, 10),
            policy
          )
        ).map((row) => ({ datetime: row.date, close: row.rate }))
      );
    } else {
      values = validSeriesValues(
        await twelveData.getTimeSeries(
          symbol,
          options.interval ?? '1day',
          options.outputsize ?? 730,
          policy
        )
      );
      if (!values.length) {
        const quote = await twelveData.getQuote(symbol, policy);
        if (quote?.close)
          values = validSeriesValues([{ datetime: quote.datetime, close: quote.close }]);
      }
    }
    if (!values.length) return { outcome: 'failed', data: [] };
    if (!token) return { outcome: 'refreshed', data: values };
    const saved = await MarketDataRepository.completeRefresh(symbol, token, values);
    if (!saved)
      return {
        outcome: 'skipped',
        data:
          reason === 'cold'
            ? validSeriesValues((await MarketDataRepository.findBySymbol(symbol))?.data)
            : [],
      };
    return { outcome: 'refreshed', data: validSeriesValues(saved.data) };
  } catch {
    // No provider URL or credentials in logs. The failed lease expires on its own.
    return { outcome: 'failed', data: [] };
  }
}
