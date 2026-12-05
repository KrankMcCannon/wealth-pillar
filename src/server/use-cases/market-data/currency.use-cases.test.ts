import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MarketDataRepository } from '@/server/repositories/market-data.repository';
import { getCurrencySnapshot } from './currency.use-cases';

vi.mock('@/server/repositories/market-data.repository', () => ({
  MarketDataRepository: { findBySymbols: vi.fn() },
}));
beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.useRealTimers());

it('skips all FX reads on EUR or an unsupported preference', async () => {
  expect(await getCurrencySnapshot('EUR')).toEqual({ currency: 'EUR', rates: {} });
  expect(await getCurrencySnapshot('INVALID')).toEqual({ currency: 'EUR', rates: {} });
  expect(MarketDataRepository.findBySymbols).not.toHaveBeenCalled();
});

it('requests only the preferred pair and uses its latest valid persisted observation', async () => {
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue([
    {
      symbol: 'EUR/USD',
      data: [
        { datetime: '2026-10-30', close: '1.1' },
        { datetime: '2026-11-03', close: '0' },
        { datetime: '2999-01-01', close: '5' },
        { datetime: '2026-11-02', close: '1.2' },
      ],
    },
    { symbol: 'EUR/CHF', data: [{ datetime: '2026-11-02', close: '0.95' }] },
  ]);
  expect(await getCurrencySnapshot('USD')).toEqual({
    currency: 'USD',
    rates: {
      USD: { base: 'EUR', quote: 'USD', date: '2026-11-02', rate: 1.2, source: 'cache' },
    },
  });
  expect(MarketDataRepository.findBySymbols).toHaveBeenCalledExactlyOnceWith(['EUR/USD']);
});

it('uses the explicit missing-rate state if the quote is missing or the repository rejects', async () => {
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValueOnce([]);
  vi.mocked(MarketDataRepository.findBySymbols).mockRejectedValueOnce(new Error('offline'));
  expect(await getCurrencySnapshot('CHF')).toEqual({ currency: 'CHF', rates: {} });
  expect(await getCurrencySnapshot('CHF')).toEqual({ currency: 'CHF', rates: {} });
});

it('bounds the non-EUR snapshot and never replaces an already-returned snapshot on late delivery', async () => {
  vi.useFakeTimers();
  const pending =
    Promise.withResolvers<Awaited<ReturnType<typeof MarketDataRepository.findBySymbols>>>();
  vi.mocked(MarketDataRepository.findBySymbols).mockReturnValueOnce(pending.promise);
  const result = getCurrencySnapshot('USD');
  await vi.advanceTimersByTimeAsync(800);
  const fallback = await result;
  pending.resolve([{ symbol: 'EUR/USD', data: [{ datetime: '2026-11-02', close: '1.2' }] }]);
  await pending.promise;
  expect(fallback).toEqual({ currency: 'USD', rates: {} });
});
