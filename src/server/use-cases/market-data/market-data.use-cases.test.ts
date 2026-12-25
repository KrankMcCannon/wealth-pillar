import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MarketDataRepository } from '@/server/repositories/market-data.repository';
import { MarketHttpError } from '@/lib/market-provider-request';
import { twelveData } from '@/lib/twelve-data';
import { getBatchMarketDataUseCase, refreshMarketSymbol } from './market-data.use-cases';
vi.mock('@/server/repositories/market-data.repository', () => ({
  MarketDataRepository: {
    findBySymbol: vi.fn(),
    findBySymbols: vi.fn(),
    tryClaimRefresh: vi.fn(),
    backoffCatalogGap: vi.fn(),
    completeRefresh: vi.fn(),
  },
}));
vi.mock('@/lib/twelve-data', () => ({ twelveData: { getTimeSeries: vi.fn(), getQuote: vi.fn() } }));
const providerValues = [
  { time: '2026-10-30', open: '12', high: '12', low: '12', close: '12', volume: '0' },
];
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(MarketDataRepository.tryClaimRefresh).mockResolvedValue('token');
  vi.mocked(MarketDataRepository.backoffCatalogGap).mockResolvedValue(true);
  vi.mocked(MarketDataRepository.completeRefresh).mockImplementation(
    async (symbol, _token, data) => ({ symbol, data })
  );
});
it('shows quote dates even when a cache was fetched much later', async () => {
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue([
    {
      symbol: 'AAA',
      data: [{ datetime: '2026-10-30', close: '12' }],
      last_updated: new Date().toISOString(),
    },
  ]);
  expect(await getBatchMarketDataUseCase(['AAA'])).toEqual([
    { symbol: 'AAA', data: [{ datetime: '2026-10-30', close: '12' }], lastUpdated: '2026-10-30' },
  ]);
  expect(twelveData.getTimeSeries).not.toHaveBeenCalled();
});
it('does not treat an empty, recently fetched cache as usable market data', async () => {
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue([
    { symbol: 'AAA', data: [], last_updated: new Date().toISOString() },
  ]);
  vi.mocked(twelveData.getTimeSeries).mockResolvedValue([]);
  vi.mocked(twelveData.getQuote).mockResolvedValue({ close: '12' } as never);
  expect(await getBatchMarketDataUseCase(['AAA'])).toEqual([
    { symbol: 'AAA', data: [], lastUpdated: null },
  ]);
  expect(twelveData.getTimeSeries).toHaveBeenCalled();
  // A quote with no provider date must never be stamped with today's date.
  expect(MarketDataRepository.completeRefresh).not.toHaveBeenCalled();
});

it('fetches ten missing symbols concurrently with a limit of three, preserving order and failures', async () => {
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue([]);
  const symbols = Array.from({ length: 10 }, (_, index) => `ASSET${index}`);
  const releases = new Map<string, () => void>();
  let active = 0;
  let peak = 0;
  vi.mocked(twelveData.getTimeSeries).mockImplementation(async (symbol) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise<void>((resolve) => releases.set(symbol, resolve));
    active--;
    if (symbol === 'ASSET1') throw new Error('Provider unavailable');
    return providerValues;
  });
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const pending = getBatchMarketDataUseCase([...symbols, 'asset0']);
    await vi.waitFor(() => expect(releases.size).toBe(3));
    expect(active).toBe(3);
    // Finish out of order, including one rejection. Free workers must keep draining the queue.
    releases.get('ASSET2')!();
    await vi.waitFor(() => expect(releases.has('ASSET3')).toBe(true));
    releases.get('ASSET1')!();
    await vi.waitFor(() => expect(releases.has('ASSET4')).toBe(true));
    for (let index = 0; index < symbols.length; index++) {
      const symbol = symbols[index]!;
      await vi.waitFor(() => expect(releases.has(symbol)).toBe(true));
      releases.get(symbol)!();
    }
    const results = await pending;
    expect(peak).toBe(3);
    expect(results.map((result) => result.symbol)).toEqual(symbols);
    expect(results[1]).toEqual({ symbol: 'ASSET1', data: [], lastUpdated: null });
    expect(results.filter((result) => result.data.length)).toHaveLength(9);
    expect(MarketDataRepository.findBySymbols).toHaveBeenCalledExactlyOnceWith(symbols);
    expect(MarketDataRepository.completeRefresh).toHaveBeenCalledTimes(9);
  } finally {
    for (const release of releases.values()) release();
    log.mockRestore();
  }
});

it('mixes fresh, stale and missing quotes without refetching fresh data', async () => {
  vi.mocked(MarketDataRepository.findBySymbols).mockResolvedValue([
    {
      symbol: 'FRESH',
      data: [{ datetime: '2026-10-30', close: 10 }],
      last_updated: new Date().toISOString(),
    },
    { symbol: 'STALE', data: [{ datetime: '2026-10-29', close: 11 }], last_updated: '2020-01-01' },
  ]);
  vi.mocked(twelveData.getTimeSeries).mockResolvedValue(providerValues);
  expect(await getBatchMarketDataUseCase(['fresh', 'stale', 'missing', 'FRESH'])).toMatchObject([
    { symbol: 'FRESH', data: [{ datetime: '2026-10-30', close: 10 }], lastUpdated: '2026-10-30' },
    { symbol: 'STALE', data: [{ datetime: '2026-10-29', close: 11 }], lastUpdated: '2026-10-29' },
    {
      symbol: 'MISSING',
      data: [{ datetime: '2026-10-30', close: '12' }],
      lastUpdated: '2026-10-30',
    },
  ]);
  expect(
    vi
      .mocked(twelveData.getTimeSeries)
      .mock.calls.map(([symbol]) => symbol)
      .sort()
  ).toEqual(['MISSING']);
});

it('passes the same scheduled attempt throttle to series and quote fallback', async () => {
  const beforeTwelveDataRequest = vi.fn(async () => {});
  vi.mocked(twelveData.getTimeSeries).mockResolvedValue([]);
  vi.mocked(twelveData.getQuote).mockResolvedValue({
    close: '12',
    datetime: '2026-10-30',
  } as Awaited<ReturnType<typeof twelveData.getQuote>>);
  expect(await refreshMarketSymbol('AAA', 'scheduled', { beforeTwelveDataRequest })).toMatchObject({
    outcome: 'refreshed',
    data: [{ close: '12', datetime: '2026-10-30' }],
  });
  const seriesPolicy = vi.mocked(twelveData.getTimeSeries).mock.calls[0]?.[3];
  expect(seriesPolicy).toMatchObject({ beforeRequest: beforeTwelveDataRequest, retries: 2 });
  expect(twelveData.getQuote).toHaveBeenCalledExactlyOnceWith('AAA', seriesPolicy);
});

it('does not call quote fallback for credentials, quota, or malformed payload', async () => {
  for (const [status, reason] of [
    [401, 'provider-auth'],
    [429, 'provider-quota'],
    [422, 'provider-invalid-response'],
  ] as const) {
    vi.mocked(twelveData.getTimeSeries).mockRejectedValueOnce(new MarketHttpError(status));
    await expect(refreshMarketSymbol('AAA', 'scheduled')).resolves.toMatchObject({
      outcome: 'failed',
      reason,
      data: [],
    });
  }
  expect(twelveData.getQuote).not.toHaveBeenCalled();
  expect(MarketDataRepository.completeRefresh).not.toHaveBeenCalled();
});

it('preserves the provider reason when the genuine not-found fallback also fails', async () => {
  vi.mocked(twelveData.getTimeSeries).mockRejectedValue(new MarketHttpError(404));
  vi.mocked(twelveData.getQuote).mockRejectedValue(new MarketHttpError(403));
  await expect(refreshMarketSymbol('AAA', 'scheduled')).resolves.toMatchObject({
    outcome: 'failed',
    reason: 'provider-entitlement',
  });
  expect(twelveData.getQuote).toHaveBeenCalledOnce();
  expect(MarketDataRepository.completeRefresh).not.toHaveBeenCalled();
});

it('only skips a scheduled lease when the cache is both usable and recently verified', async () => {
  vi.mocked(MarketDataRepository.tryClaimRefresh).mockResolvedValue(null);
  const old = {
    symbol: 'AAA',
    data: [{ datetime: '2026-10-30', close: '12' }],
    last_updated: '2026-10-30T12:00:00Z',
  };
  vi.mocked(MarketDataRepository.findBySymbol)
    .mockResolvedValueOnce(old)
    .mockResolvedValueOnce({
      ...old,
      last_checked_at: new Date().toISOString(),
    });
  await expect(refreshMarketSymbol('AAA', 'scheduled')).resolves.toMatchObject({
    outcome: 'failed',
    reason: 'cache-unverified',
  });
  await expect(refreshMarketSymbol('AAA', 'scheduled')).resolves.toMatchObject({
    outcome: 'skipped',
    data: old.data,
  });
  expect(twelveData.getTimeSeries).not.toHaveBeenCalled();
});

it.each([
  { series: 404, cached: true, optionalCatalog: true, gap: true },
  { series: null, cached: true, optionalCatalog: true, gap: false },
  { series: 404, cached: false, optionalCatalog: true, gap: false },
  { series: 404, cached: true, optionalCatalog: false, gap: false },
])(
  'requires both 404s, real existing history and optional scope: %j',
  async ({ series, cached, optionalCatalog, gap }) => {
    if (series === 404)
      vi.mocked(twelveData.getTimeSeries).mockRejectedValue(new MarketHttpError(series));
    else vi.mocked(twelveData.getTimeSeries).mockResolvedValue([]);
    vi.mocked(twelveData.getQuote).mockRejectedValue(new MarketHttpError(404));
    vi.mocked(MarketDataRepository.findBySymbol).mockResolvedValue({
      symbol: 'AAA',
      data: cached
        ? [{ datetime: '2026-10-30', close: '12' }]
        : [{ datetime: 'invalid', close: '0' }],
    });
    const result = await refreshMarketSymbol('AAA', 'scheduled', { optionalCatalog });
    expect(result).toMatchObject({ outcome: 'failed', reason: 'not-found' });
    expect('catalogGap' in result).toBe(gap);
    expect(MarketDataRepository.backoffCatalogGap).toHaveBeenCalledTimes(gap ? 1 : 0);
    expect(MarketDataRepository.completeRefresh).not.toHaveBeenCalled();
  }
);

it.each([
  { dryRun: true, reason: 'not-found', gap: true },
  { dryRun: false, reason: 'cache-unverified', gap: false },
])(
  'does not persist private diagnostics or hide a lost lease: %j',
  async ({ dryRun, reason, gap }) => {
    vi.mocked(twelveData.getTimeSeries).mockRejectedValue(new MarketHttpError(404));
    vi.mocked(twelveData.getQuote).mockRejectedValue(new MarketHttpError(404));
    vi.mocked(MarketDataRepository.findBySymbol).mockResolvedValue({
      symbol: 'AAA',
      data: [{ datetime: '2026-10-30', close: '12' }],
    });
    vi.mocked(MarketDataRepository.backoffCatalogGap).mockResolvedValue(false);
    const result = await refreshMarketSymbol('AAA', 'scheduled', { dryRun, optionalCatalog: true });
    expect(result).toMatchObject({ outcome: 'failed', reason });
    expect('catalogGap' in result).toBe(gap);
    expect(MarketDataRepository.tryClaimRefresh).toHaveBeenCalledTimes(dryRun ? 0 : 1);
    expect(MarketDataRepository.backoffCatalogGap).toHaveBeenCalledTimes(dryRun ? 0 : 1);
  }
);

it.each([
  { responses: [5_000], expected: 'refreshed' },
  { responses: [11_000, 5_000], expected: 'refreshed' },
  { responses: [11_000, 11_000], expected: 'failed' },
])(
  'bounds scheduled FX retries without masking persistent timeouts: %j',
  async ({ responses, expected }) => {
    vi.useFakeTimers();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), ms);
      return controller.signal;
    });
    const fetchFx = vi.fn<typeof fetch>();
    for (const delay of responses) {
      fetchFx.mockImplementationOnce(async (_url, init) => {
        const signal = init?.signal;
        return new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(
            () =>
              resolve(
                Response.json([{ base: 'EUR', quote: 'CHF', date: '2026-10-30', rate: 0.94 }])
              ),
            delay
          );
          signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(signal.reason);
            },
            { once: true }
          );
        });
      });
    }
    vi.stubGlobal('fetch', fetchFx);
    try {
      const refresh = refreshMarketSymbol('EUR/CHF', 'scheduled', { optionalCatalog: true });
      await vi.advanceTimersByTimeAsync(24_000);
      const result = await refresh;
      expect(fetchFx).toHaveBeenCalledTimes(responses.length);
      expect(twelveData.getTimeSeries).not.toHaveBeenCalled();
      expect(result.outcome).toBe(expected);
      if (expected === 'failed') {
        expect(result).toMatchObject({ reason: 'provider-timeout', data: [] });
        expect(MarketDataRepository.completeRefresh).not.toHaveBeenCalled();
      } else {
        expect(MarketDataRepository.completeRefresh).toHaveBeenCalledExactlyOnceWith(
          'EUR/CHF',
          'token',
          [{ datetime: '2026-10-30', close: 0.94 }]
        );
      }
    } finally {
      vi.unstubAllGlobals();
      timeout.mockRestore();
      vi.useRealTimers();
    }
  }
);

describe('Frankfurter history windows', () => {
  const symbol = 'EUR/CHF';
  const recent = [{ datetime: '2026-12-18', close: 0.94 }];
  const healthy = Array.from({ length: 731 }, (_, i) => {
    const date = new Date(Date.UTC(2024, 11, 20 + i));
    return { datetime: date.toISOString().slice(0, 10), close: 0.95 };
  }).filter(({ datetime }) => ![0, 6].includes(new Date(datetime).getUTCDay()));
  healthy.push(...recent);
  const rate = (date: string, value = 0.93) => ({ base: 'EUR', quote: 'CHF', date, rate: value });
  const provider = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T14:00:00Z')); // Sunday; Friday is a valid latest date.
    provider.mockReset();
    vi.stubGlobal('fetch', provider);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const requestedFrom = () => new URL(String(provider.mock.calls[0]?.[0])).searchParams.get('from');

  it('updates the 14-day overlap with revised rates and accepts Friday on Sunday', async () => {
    vi.mocked(MarketDataRepository.findBySymbol).mockResolvedValue({ symbol, data: healthy });
    provider.mockResolvedValueOnce(Response.json([rate('2026-12-18')]));
    expect(await refreshMarketSymbol(symbol, 'scheduled')).toMatchObject({ outcome: 'refreshed' });
    expect(requestedFrom()).toBe('2026-12-07');
    expect(provider).toHaveBeenCalledOnce();
    expect(MarketDataRepository.completeRefresh).toHaveBeenCalledExactlyOnceWith(symbol, 'token', [
      { datetime: '2026-12-18', close: 0.93 },
    ]);
  });

  it.each([
    { name: 'empty cache', data: [] },
    { name: 'insufficient history', data: recent },
    { name: 'gap before the overlap', data: [{ datetime: '2026-11-18', close: 0.92 }] },
  ])('uses the standard two years for $name', async ({ data }) => {
    vi.mocked(MarketDataRepository.findBySymbol).mockResolvedValue({ symbol, data });
    provider.mockResolvedValueOnce(Response.json([rate('2026-12-18')]));
    expect(await refreshMarketSymbol(symbol, 'scheduled')).toMatchObject({ outcome: 'refreshed' });
    expect(requestedFrom()).toBe('2024-12-20');
    expect(provider).toHaveBeenCalledOnce();
  });

  it('can explicitly repair older gaps without waiting for the recent-check interval', async () => {
    vi.mocked(MarketDataRepository.findBySymbol).mockResolvedValue({ symbol, data: healthy });
    provider.mockResolvedValueOnce(Response.json([rate('2025-03-01'), rate('2026-12-18')]));
    expect(await refreshMarketSymbol(symbol, 'scheduled', { fxFullHistory: true })).toMatchObject({
      outcome: 'refreshed',
    });
    expect(requestedFrom()).toBe('2024-12-20');
    expect(MarketDataRepository.tryClaimRefresh).toHaveBeenCalledExactlyOnceWith(symbol, 0);
    expect(MarketDataRepository.completeRefresh).toHaveBeenCalledExactlyOnceWith(symbol, 'token', [
      { datetime: '2025-03-01', close: 0.93 },
      { datetime: '2026-12-18', close: 0.93 },
    ]);
  });

  it('does not report an explicit repair as done if another worker has the lease', async () => {
    vi.mocked(MarketDataRepository.tryClaimRefresh).mockResolvedValue(null);
    expect(await refreshMarketSymbol(symbol, 'scheduled', { fxFullHistory: true })).toMatchObject({
      outcome: 'failed',
      reason: 'cache-unverified',
    });
    expect(provider).not.toHaveBeenCalled();
    expect(MarketDataRepository.completeRefresh).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'empty history', rows: [], reason: 'provider-unavailable' },
    { label: 'older data only', rows: [rate('2026-12-17')], reason: 'provider-invalid-response' },
    {
      label: 'data outside the window',
      rows: [rate('2026-12-06')],
      reason: 'provider-invalid-response',
    },
  ])('leaves stored data unverified when the provider returns $label', async ({ rows, reason }) => {
    vi.mocked(MarketDataRepository.findBySymbol).mockResolvedValue({ symbol, data: healthy });
    provider.mockResolvedValueOnce(Response.json(rows));
    expect(await refreshMarketSymbol(symbol, 'scheduled')).toMatchObject({
      outcome: 'failed',
      reason,
    });
    expect(MarketDataRepository.completeRefresh).not.toHaveBeenCalled();
  });

  it('uses the cold path unchanged and does not add a cache read', async () => {
    provider.mockResolvedValueOnce(Response.json([rate('2026-12-18')]));
    expect(await refreshMarketSymbol(symbol, 'cold')).toMatchObject({ outcome: 'refreshed' });
    expect(requestedFrom()).toBe('2024-12-20');
    expect(MarketDataRepository.findBySymbol).not.toHaveBeenCalled();
  });

  it('checks the full window in dry run without claiming or completing a lease', async () => {
    vi.mocked(MarketDataRepository.findBySymbol).mockResolvedValue({ symbol, data: healthy });
    provider.mockResolvedValueOnce(Response.json([rate('2026-12-18')]));
    expect(
      await refreshMarketSymbol(symbol, 'scheduled', {
        fxFullHistory: true,
        dryRun: true,
      })
    ).toMatchObject({ outcome: 'refreshed' });
    expect(requestedFrom()).toBe('2024-12-20');
    expect(MarketDataRepository.tryClaimRefresh).not.toHaveBeenCalled();
    expect(MarketDataRepository.completeRefresh).not.toHaveBeenCalled();
  });
});
