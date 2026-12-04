import { fetchExchangeRates } from '@/lib/currency/frankfurter';
import { isCurrency, type CurrencySnapshot } from '@/lib/currency/types';
import { MarketDataRepository } from '@/server/repositories/market-data.repository';
import { latestQuoteDate, validSeriesValues } from '@/lib/types/market-data.types';

export async function getCurrencySnapshot(currency: string): Promise<CurrencySnapshot> {
  const snapshot: CurrencySnapshot = {
    currency: isCurrency(currency) ? currency : 'EUR',
    rates: {},
  };
  const requested = ['USD', 'GBP', 'CHF'] as const;
  try {
    for (const row of await fetchExchangeRates('EUR', [...requested], undefined, undefined, {
      retries: 1,
      budgetMs: 8000,
    })) {
      if (row.base === 'EUR' && isCurrency(row.quote)) {
        const current = snapshot.rates[row.quote];
        if (!current || row.date > current.date) snapshot.rates[row.quote] = row;
      }
    }
  } catch {
    // Evaluate the same per-pair fallback after a partial response or an outage.
  }
  const missing = requested.filter((quote) => !snapshot.rates[quote]);
  if (!missing.length) return snapshot;
  try {
    for (const row of await MarketDataRepository.findBySymbols(
      missing.map((quote) => `EUR/${quote}`)
    )) {
      const quote = missing.find((value) => row.symbol === `EUR/${value}`);
      const date = latestQuoteDate(row.data);
      const point = validSeriesValues(row.data).find((p) => p.datetime === date);
      if (quote && date && point)
        snapshot.rates[quote] = {
          base: 'EUR',
          quote,
          date,
          rate: Number(point.close),
          source: 'cache',
        };
    }
  } catch {
    // Missing rates remain unavailable and are never replaced with parity.
  }
  return snapshot;
}
