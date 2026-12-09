export type MarketRequestPolicy = {
  retries?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
  budgetMs?: number;
  signal?: AbortSignal;
  beforeRequest?: (signal: AbortSignal) => Promise<void>;
};

export class MarketHttpError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs = 0
  ) {
    super(`Market provider HTTP ${status}`);
  }
}

function retryAfter(value: string | null, now: number) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  return Math.max(0, Date.parse(value) - now) || 0;
}

const transient = (error: unknown) =>
  !(error instanceof MarketHttpError) || error.status === 429 || error.status >= 500;

function waitForMarketRequest(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Space actual provider attempts, including retries, across one scheduled run. */
export function createMarketRequestThrottle(spacingMs: number) {
  let nextRequestAt = 0;
  return async (signal: AbortSignal) => {
    let delay: number;
    while ((delay = nextRequestAt - Date.now()) > 0) {
      await waitForMarketRequest(delay, signal);
    }
    signal.throwIfAborted();
    nextRequestAt = Date.now() + spacingMs;
  };
}

export async function fetchMarketJson(
  url: string,
  revalidate: number,
  policy: MarketRequestPolicy = {},
  decode: (body: unknown) => unknown = (body) => body
): Promise<unknown> {
  const retries = Math.max(0, Math.min(3, Math.trunc(policy.retries ?? 0)));
  const timeout = policy.timeoutMs ?? 4000;
  const budget = AbortSignal.timeout(policy.budgetMs ?? (retries + 1) * timeout + 2000);
  const started = Date.now();
  const overall = policy.signal ? AbortSignal.any([policy.signal, budget]) : budget;
  let previousQuota: MarketHttpError | undefined;
  const terminalError = (error: unknown) =>
    previousQuota && error instanceof DOMException && error.name === 'TimeoutError'
      ? previousQuota
      : error;
  for (let attempt = 0; ; attempt++) {
    try {
      overall.throwIfAborted();
      await policy.beforeRequest?.(overall);
      overall.throwIfAborted();
      const response = await fetch(url, {
        next: { revalidate },
        signal: AbortSignal.any([overall, AbortSignal.timeout(timeout)]),
      });
      if (!response.ok) {
        response.body?.cancel().catch(() => undefined);
        throw new MarketHttpError(
          response.status,
          retryAfter(response.headers.get('Retry-After'), Date.now())
        );
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch (error) {
        if (error instanceof SyntaxError) throw new MarketHttpError(422);
        throw error;
      }
      return decode(body);
    } catch (error) {
      if (error instanceof MarketHttpError) {
        previousQuota = error.status === 429 ? error : undefined;
      }
      if (attempt >= retries || overall.aborted || !transient(error)) throw terminalError(error);
      const base = (policy.retryDelayMs ?? 250) * 2 ** attempt;
      const wait = Math.max(
        Math.round(base * (0.75 + Math.random() * 0.5)),
        error instanceof MarketHttpError ? error.retryAfterMs : 0
      );
      if (Date.now() - started + wait >= (policy.budgetMs ?? (retries + 1) * timeout + 2000))
        throw terminalError(error);
      if (wait) {
        try {
          await waitForMarketRequest(wait, overall);
        } catch (reason) {
          throw terminalError(reason);
        }
      }
    }
  }
}
