export type MarketRequestPolicy = {
  retries?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
  budgetMs?: number;
  signal?: AbortSignal;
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
  for (let attempt = 0; ; attempt++) {
    overall.throwIfAborted();
    try {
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
      if (attempt >= retries || overall.aborted || !transient(error)) throw error;
      const base = (policy.retryDelayMs ?? 250) * 2 ** attempt;
      const wait = Math.max(
        Math.round(base * (0.75 + Math.random() * 0.5)),
        error instanceof MarketHttpError ? error.retryAfterMs : 0
      );
      if (Date.now() - started + wait >= (policy.budgetMs ?? (retries + 1) * timeout + 2000))
        throw error;
      if (wait) {
        await new Promise<void>((resolve, reject) => {
          const abort = () => {
            clearTimeout(timer);
            reject(overall.reason);
          };
          const timer = setTimeout(() => {
            overall.removeEventListener('abort', abort);
            resolve();
          }, wait);
          overall.addEventListener('abort', abort, { once: true });
        });
      }
    }
  }
}
