import { isCurrency } from '@/lib/currency/types';
import { MarketHttpError } from '@/lib/market-provider-request';

/** An unavailable response is not evidence that a listing was retired. */
export type MarketRefreshFailure =
  | 'provider-auth'
  | 'provider-entitlement'
  | 'provider-quota'
  | 'provider-unavailable'
  | 'provider-invalid-response'
  | 'not-found'
  | 'no-usable-data'
  | 'cache-unverified'
  | 'cache-error';

export function marketProviderFailure(error: unknown): MarketRefreshFailure {
  if (!(error instanceof MarketHttpError)) return 'provider-unavailable';
  if (error.status === 401) return 'provider-auth';
  if (error.status === 403) return 'provider-entitlement';
  if (error.status === 404) return 'not-found';
  if (error.status === 429) return 'provider-quota';
  if (error.status >= 500) return 'provider-unavailable';
  return 'provider-invalid-response';
}

export function stopsTwelveDataSweep(reason: MarketRefreshFailure) {
  // 403 may refer to a single market; 404 may refer to a single symbol.
  return reason === 'provider-auth' || reason === 'provider-quota';
}

// This is for the optional lookup only, never for the required refresh list.
export function planMarketCatalogExclusions(
  required: ReadonlySet<string>,
  historicalOnly: readonly string[]
): string[] {
  return [...new Set([...required, ...historicalOnly])];
}

type RefreshResult =
  { outcome: 'refreshed' | 'skipped' } | { outcome: 'failed'; reason: MarketRefreshFailure };

export async function runScheduledMarketRefresh({
  symbols,
  required,
  refresh,
  signal,
}: {
  symbols: readonly string[];
  required: ReadonlySet<string>;
  refresh: (symbol: string) => Promise<RefreshResult>;
  signal: AbortSignal;
}) {
  const stats = { refreshed: 0, cached: 0, failed: 0, deferred: 0 };
  const failedByReason: Record<string, number> = {};
  let twelveBlocked: MarketRefreshFailure | undefined;

  function record(symbol: string, reason: MarketRefreshFailure | 'run-budget') {
    const priority = required.has(symbol) ? 'required' : 'optional';
    const key = `${priority}:${reason}`;
    failedByReason[key] = (failedByReason[key] ?? 0) + 1;
  }

  for (const symbol of symbols) {
    const [base, quote] = symbol.split('/');
    const fx = isCurrency(base) && isCurrency(quote);
    if (signal.aborted) {
      stats.deferred++;
      record(symbol, 'run-budget');
    } else if (twelveBlocked && !fx) {
      stats.deferred++;
      record(symbol, twelveBlocked);
    } else {
      const result = await refresh(symbol);
      if (result.outcome === 'failed') {
        stats.failed++;
        record(symbol, result.reason);
        if (!fx && stopsTwelveDataSweep(result.reason)) twelveBlocked = result.reason;
      } else if (result.outcome === 'refreshed') {
        stats.refreshed++;
      } else {
        stats.cached++;
      }
    }
  }
  return { ...stats, failedByReason };
}
