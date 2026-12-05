import { isCurrency, type CurrencySnapshot } from '@/lib/currency/types';
import { withTimeout } from '@/lib/utils/with-timeout';
import { MarketDataRepository } from '@/server/repositories/market-data.repository';
import { validSeriesValues } from '@/lib/types/market-data.types';

/**
 * Session display only. Do not fetch a live rate on a user navigation: the existing
 * scheduled FX updater owns refresh. Accounting operations validate their own rates.
 */
export async function getCurrencySnapshot(preference: string): Promise<CurrencySnapshot> {
  const currency = isCurrency(preference) ? preference : 'EUR';
  if (currency === 'EUR') return { currency, rates: {} };

  const symbol = `EUR/${currency}`;
  const rows = await withTimeout(MarketDataRepository.findBySymbols([symbol]), 800, []);
  const row = rows.find((item) => item.symbol === symbol);
  const point = validSeriesValues(row?.data ?? []).reduce<
    (typeof rows)[number]['data'][number] | undefined
  >((latest, entry) => (!latest || entry.datetime! > latest.datetime! ? entry : latest), undefined);
  if (!point?.datetime) return { currency, rates: {} };
  return {
    currency,
    rates: {
      [currency]: {
        base: 'EUR',
        quote: currency,
        date: point.datetime,
        rate: Number(point.close),
        source: 'cache',
      },
    },
  };
}
