import { beforeEach, expect, it, vi } from 'vitest';
import { fetchExchangeRates } from '@/lib/currency/frankfurter';
import { MarketDataRepository } from '@/server/repositories/market-data.repository';
import { getCurrencySnapshot } from './currency.use-cases';
vi.mock('@/lib/currency/frankfurter', () => ({ fetchExchangeRates: vi.fn() }));
vi.mock('@/server/repositories/market-data.repository', () => ({
  MarketDataRepository: { findBySymbols: vi.fn() },
}));
beforeEach(() => vi.resetAllMocks());
it('loads only real rates for every supported display currency', async () => {
  vi.mocked(fetchExchangeRates).mockResolvedValue([
    { base: 'EUR', quote: 'USD', rate: 1.2, date: '2026-11-02' },
  ]);
  expect(await getCurrencySnapshot('USD')).toEqual({
    currency: 'USD',
    rates: { USD: { base: 'EUR', quote: 'USD', rate: 1.2, date: '2026-11-02' } },
  });
});
it('uses a dated cached quote during an outage and leaves missing rates unavailable', async () => {
  vi.mocked(fetchExchangeRates).mockRejectedValue(new Error('offline'));
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue([
    { symbol: 'EUR/USD', data: [{ datetime: '2026-10-30', close: '1.1' }] },
  ]);
  const cached = await getCurrencySnapshot('USD');
  expect(cached.rates.USD).toEqual({
    base: 'EUR',
    quote: 'USD',
    rate: 1.1,
    date: '2026-10-30',
    source: 'cache',
  });
  expect(cached.rates.GBP).toBeUndefined();
  vi.mocked(MarketDataRepository.findBySymbols).mockRejectedValue(new Error('db unavailable'));
  expect(await getCurrencySnapshot('GBP')).toEqual({ currency: 'GBP', rates: {} });
});

it('fills only missing pairs from cache after a partial provider response', async () => {
  vi.mocked(fetchExchangeRates).mockResolvedValue([
    { base: 'EUR', quote: 'USD', rate: 1.2, date: '2026-11-02' },
  ]);
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue([
    { symbol: 'EUR/GBP', data: [{ datetime: '2026-10-30', close: '0.9' }] },
    { symbol: 'EUR/USD', data: [{ datetime: '2026-10-30', close: '1.1' }] },
  ]);
  const { rates } = await getCurrencySnapshot('GBP');
  expect(MarketDataRepository.findBySymbols).toHaveBeenCalledExactlyOnceWith([
    'EUR/USD',
    'EUR/GBP',
    'EUR/CHF',
  ]);
  expect(rates.USD?.rate).toBe(1.2);
  expect(rates.GBP).toMatchObject({ rate: 0.9, source: 'cache' });
  expect(rates.CHF).toBeUndefined();
});

it('reuses unchanged FX pairs based on the last successful check, not observation or change dates', async () => {
  const checkedAt = new Date(Date.now() - 3_600_000).toISOString();
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue(
    ['USD', 'GBP', 'CHF'].map((quote) => ({
      symbol: `EUR/${quote}`,
      data: [{ datetime: '2026-10-30', close: '1.1' }],
      last_updated: '2026-10-30T00:00:00.000Z',
      last_checked_at: checkedAt,
    }))
  );
  expect((await getCurrencySnapshot('USD')).rates.USD).toMatchObject({
    source: 'cache',
    date: '2026-10-30',
    rate: 1.1,
  });
  expect(fetchExchangeRates).not.toHaveBeenCalled();
});

it('requests only unchecked, expired or unusable pairs, retaining dated partial fallback', async () => {
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue([
    {
      symbol: 'EUR/USD',
      data: [{ datetime: '2026-10-30', close: '1.1' }],
      last_checked_at: new Date().toISOString(),
    },
    {
      symbol: 'EUR/GBP',
      data: [{ datetime: '2026-10-29', close: '0.9' }],
      last_checked_at: new Date(Date.now() - 21 * 3_600_000).toISOString(),
    },
    {
      symbol: 'EUR/CHF',
      data: [{ datetime: '2026-10-31', close: 'NaN' }],
      last_checked_at: new Date().toISOString(),
    },
  ]);
  vi.mocked(fetchExchangeRates).mockResolvedValue([
    { base: 'EUR', quote: 'CHF', rate: 0.9, date: '2026-11-02' },
  ]);
  const { rates } = await getCurrencySnapshot('CHF');
  expect(fetchExchangeRates).toHaveBeenCalledExactlyOnceWith(
    'EUR',
    ['GBP', 'CHF'],
    undefined,
    undefined,
    expect.anything()
  );
  expect(rates.USD).toMatchObject({ date: '2026-10-30', source: 'cache' });
  expect(rates.GBP).toMatchObject({ date: '2026-10-29', source: 'cache' });
  expect(rates.CHF).toMatchObject({ date: '2026-11-02', rate: 0.9 });
});

it('does not replace a newer persisted observation with an older successful provider quote', async () => {
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue([
    { symbol: 'EUR/USD', data: [{ datetime: '2026-11-02', close: '1.2' }] },
  ]);
  vi.mocked(fetchExchangeRates).mockResolvedValue([
    { base: 'EUR', quote: 'USD', rate: 1.1, date: '2026-10-30' },
  ]);
  const { rates } = await getCurrencySnapshot('USD');
  expect(rates.USD).toMatchObject({ date: '2026-11-02', rate: 1.2, source: 'cache' });
});
