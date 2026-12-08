import { describe, expect, it, vi } from 'vitest';
import { MarketHttpError } from '@/lib/market-provider-request';
import { historicalOnlyCatalogSymbols } from './listing-lifecycle';
import {
  marketProviderFailure,
  planMarketCatalogExclusions,
  runScheduledMarketRefresh,
} from './scheduled-refresh-policy';

describe('market refresh sweep', () => {
  it('excludes the retired listing from optional selection but never from required work', async () => {
    const required = new Set(['BTM', 'EUR/USD']);
    expect(planMarketCatalogExclusions(new Set(['EUR/USD']), historicalOnlyCatalogSymbols)).toEqual(
      ['EUR/USD', 'BTM']
    );
    const refresh = vi.fn(async (_symbol: string) => ({ outcome: 'refreshed' as const }));
    await runScheduledMarketRefresh({
      required,
      symbols: [...required],
      refresh,
      signal: new AbortController().signal,
    });
    expect(refresh.mock.calls.map(([symbol]) => symbol)).toEqual([...required]);
  });

  it('still tries FX after provider quota exhaustion and reports all deferred equities', async () => {
    const refresh = vi.fn(async (symbol: string) =>
      symbol === 'AAA'
        ? ({ outcome: 'failed', reason: 'provider-quota' } as const)
        : ({ outcome: 'refreshed' } as const)
    );
    const result = await runScheduledMarketRefresh({
      required: new Set(['AAA', 'EUR/USD', 'HELD']),
      symbols: ['AAA', 'EUR/USD', 'HELD', 'OPT'],
      refresh,
      signal: new AbortController().signal,
    });
    expect(refresh.mock.calls.map(([symbol]) => symbol)).toEqual(['AAA', 'EUR/USD']);
    expect(result).toMatchObject({
      refreshed: 1,
      cached: 0,
      failed: 1,
      deferred: 2,
      failedByReason: { 'required:provider-quota': 2, 'optional:provider-quota': 1 },
    });
  });

  it('keeps an unknown optional missing listing red, without blocking the next symbol', async () => {
    const refresh = vi.fn(async (symbol: string) =>
      symbol === 'OPT'
        ? ({ outcome: 'failed', reason: 'not-found' } as const)
        : ({ outcome: 'skipped' } as const)
    );
    const result = await runScheduledMarketRefresh({
      required: new Set(['AAA']),
      symbols: ['AAA', 'OPT', 'NEXT'],
      refresh,
      signal: new AbortController().signal,
    });
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({
      cached: 2,
      failed: 1,
      failedByReason: { 'optional:not-found': 1 },
    });
  });

  it('does not count budget-expired work as success', async () => {
    const controller = new AbortController();
    controller.abort();
    const refresh = vi.fn();
    const result = await runScheduledMarketRefresh({
      required: new Set(['AAA']),
      symbols: ['AAA', 'OPT'],
      refresh,
      signal: controller.signal,
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      deferred: 2,
      failedByReason: {
        'required:run-budget': 1,
        'optional:run-budget': 1,
      },
    });
  });

  it.each([
    [401, 'provider-auth'],
    [403, 'provider-entitlement'],
    [404, 'not-found'],
    [429, 'provider-quota'],
    [500, 'provider-unavailable'],
    [422, 'provider-invalid-response'],
  ])('classifies status %s without provider detail', (code, expected) => {
    expect(marketProviderFailure(new MarketHttpError(code))).toBe(expected);
  });
});

it('warns only for proven optional catalog gaps, never for a required symbol', async () => {
  const events = vi.fn();
  const result = await runScheduledMarketRefresh({
    required: new Set(['PRIVATE', 'EUR/USD']),
    symbols: ['PRIVATE', 'EUR/USD', 'OPTIONAL', 'OTHER'],
    refresh: async (symbol) =>
      symbol === 'EUR/USD'
        ? { outcome: 'failed', reason: 'provider-timeout' }
        : symbol === 'OTHER'
          ? { outcome: 'failed', reason: 'provider-unavailable' }
          : { outcome: 'failed', reason: 'not-found', catalogGap: true },
    signal: new AbortController().signal,
    onDiagnostic: events,
  });
  expect(result).toMatchObject({
    failed: 3,
    catalogGaps: 1,
    diagnosticsByReason: {
      'failed:required:twelve-data:not-found': 1,
      'failed:required:frankfurter:provider-timeout': 1,
      'catalog-gap:optional:twelve-data:not-found': 1,
      'failed:optional:twelve-data:provider-unavailable': 1,
    },
  });
  expect(result.failedByReason['optional:not-found']).toBeUndefined();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|EUR\/USD|OPTIONAL|OTHER/);
  expect(events).toHaveBeenCalledWith(
    expect.objectContaining({ symbol: 'PRIVATE', priority: 'required' })
  );
});

it('preserves a sanitized Frankfurter HTTP cause and distinguishes timeout', () => {
  expect(
    marketProviderFailure(
      new Error('EXCHANGE_RATE_UNAVAILABLE', { cause: new MarketHttpError(503) })
    )
  ).toBe('provider-unavailable');
  expect(
    marketProviderFailure(
      new Error('EXCHANGE_RATE_UNAVAILABLE', { cause: new MarketHttpError(429) })
    )
  ).toBe('provider-quota');
  expect(marketProviderFailure(new DOMException('private upstream request', 'TimeoutError'))).toBe(
    'provider-timeout'
  );
  expect(marketProviderFailure(new Error('private upstream request'))).toBe('provider-unavailable');
});
