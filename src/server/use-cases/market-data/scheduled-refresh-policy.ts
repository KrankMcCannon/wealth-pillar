import { isCurrency } from '@/lib/currency/types';
import { MarketHttpError } from '@/lib/market-provider-request';

/** An unavailable response is not evidence that a listing was retired. */
export type MarketRefreshFailure =
  | 'provider-auth'
  | 'provider-entitlement'
  | 'provider-quota'
  | 'provider-unavailable'
  | 'provider-timeout'
  | 'provider-invalid-response'
  | 'not-found'
  | 'no-usable-data'
  | 'cache-unverified'
  | 'cache-error';

export function marketProviderFailure(error: unknown): MarketRefreshFailure {
  // Frankfurter wraps transport failures in the app-facing error with a sanitized cause.
  if (error instanceof Error && error.message === 'EXCHANGE_RATE_UNAVAILABLE') error = error.cause;
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'provider-timeout';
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
  | { outcome: 'refreshed' | 'skipped' }
  | { outcome: 'failed'; reason: MarketRefreshFailure; catalogGap?: true };

export function marketProviderFor(symbol: string): 'frankfurter' | 'twelve-data' {
  const [base, quote, extra] = symbol.split('/');
  return extra === undefined && isCurrency(base) && isCurrency(quote)
    ? 'frankfurter'
    : 'twelve-data';
}

type FailureReason = MarketRefreshFailure | 'run-budget';
export type MarketRefreshDiagnostic = {
  symbol: string;
  priority: 'required' | 'optional';
  provider: ReturnType<typeof marketProviderFor>;
  outcome: 'failed' | 'deferred' | 'catalog-gap';
  reason: FailureReason;
};

export async function runScheduledMarketRefresh({
  symbols,
  required,
  refresh,
  signal,
  onDiagnostic,
}: {
  symbols: readonly string[];
  required: ReadonlySet<string>;
  refresh: (symbol: string) => Promise<RefreshResult>;
  signal: AbortSignal;
  onDiagnostic?: (event: MarketRefreshDiagnostic) => void;
}) {
  const stats = { refreshed: 0, cached: 0, failed: 0, deferred: 0, catalogGaps: 0 };
  const failedByReason: Record<string, number> = {};
  const diagnosticsByReason: Record<string, number> = {};
  let twelveBlocked: MarketRefreshFailure | undefined;

  function record(
    symbol: string,
    outcome: MarketRefreshDiagnostic['outcome'],
    reason: FailureReason
  ) {
    const priority = required.has(symbol) ? 'required' : 'optional';
    const provider = marketProviderFor(symbol);
    const key = `${priority}:${reason}`;
    if (outcome !== 'catalog-gap') failedByReason[key] = (failedByReason[key] ?? 0) + 1;
    const diagnostic = `${outcome}:${priority}:${provider}:${reason}`;
    diagnosticsByReason[diagnostic] = (diagnosticsByReason[diagnostic] ?? 0) + 1;
    onDiagnostic?.({ symbol, outcome, priority, provider, reason });
  }

  for (const symbol of symbols) {
    const fx = marketProviderFor(symbol) === 'frankfurter';
    if (signal.aborted) {
      stats.deferred++;
      record(symbol, 'deferred', 'run-budget');
    } else if (twelveBlocked && !fx) {
      stats.deferred++;
      record(symbol, 'deferred', twelveBlocked);
    } else {
      const result = await refresh(symbol);
      if (result.outcome === 'failed') {
        if (!required.has(symbol) && !fx && result.reason === 'not-found' && result.catalogGap) {
          stats.catalogGaps++;
          record(symbol, 'catalog-gap', result.reason);
        } else {
          stats.failed++;
          record(symbol, 'failed', result.reason);
          if (!fx && stopsTwelveDataSweep(result.reason)) twelveBlocked = result.reason;
        }
      } else if (result.outcome === 'refreshed') {
        stats.refreshed++;
      } else {
        stats.cached++;
      }
    }
  }
  return { ...stats, failedByReason, diagnosticsByReason };
}
