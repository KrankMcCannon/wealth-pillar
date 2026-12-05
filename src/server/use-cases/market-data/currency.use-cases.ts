import { fetchExchangeRates } from '@/lib/currency/frankfurter';
import { isCurrency, type CurrencySnapshot, type ExchangeRate } from '@/lib/currency/types';
import { MarketDataRepository } from '@/server/repositories/market-data.repository';
import { validSeriesValues } from '@/lib/types/market-data.types';
import { SCHEDULED_CHECK_INTERVAL_MS } from './refresh-policy';

const QUOTES = ['USD', 'GBP', 'CHF'] as const;
type Quote = (typeof QUOTES)[number];

export async function getCurrencySnapshot(currency: string): Promise<CurrencySnapshot> {
  const snapshot: CurrencySnapshot = {
    currency: isCurrency(currency) ? currency : 'EUR',
    rates: {},
  };
  const cachedRates: Partial<Record<Quote, ExchangeRate>> = {};
  const now = Date.now();
  try {
    for (const row of await MarketDataRepository.findBySymbols(
      QUOTES.map((quote) => `EUR/${quote}`)
    )) {
      const quote = QUOTES.find((value) => row.symbol === `EUR/${value}`);
      const point = validSeriesValues(row.data).reduce<(typeof row.data)[number] | undefined>(
        (latest, value) => (!latest || value.datetime! > latest.datetime! ? value : latest),
        undefined
      );
      if (!quote || !point?.datetime) continue;
      const rate: ExchangeRate = {
        base: 'EUR',
        quote,
        date: point.datetime,
        rate: Number(point.close),
        source: 'cache',
      };
      cachedRates[quote] = rate;
      const checkedAt = Date.parse(row.last_checked_at ?? '');
      if (checkedAt <= now && now - checkedAt < SCHEDULED_CHECK_INTERVAL_MS)
        snapshot.rates[quote] = rate;
    }
  } catch {
    // Frankfurter can still supply rates if the cache cannot be read.
  }

  const missing = QUOTES.filter((quote) => !snapshot.rates[quote]);
  if (!missing.length) return snapshot;
  try {
    for (const row of await fetchExchangeRates('EUR', missing, undefined, undefined, {
      retries: 1,
      budgetMs: 8000,
    })) {
      const quote = missing.find((value) => row.quote === value);
      if (quote && row.base === 'EUR') {
        const current = snapshot.rates[quote];
        if (!current || row.date > current.date) snapshot.rates[quote] = row;
      }
    }
  } catch {
    // Evaluate the same per-pair fallback after a partial response or an outage.
  }
  for (const quote of missing) {
    const fallback = cachedRates[quote];
    const live = snapshot.rates[quote];
    if (fallback && (!live || fallback.date > live.date)) snapshot.rates[quote] = fallback;
  }
  return snapshot;
}
