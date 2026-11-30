import type { ExchangeRate } from './types';
const API = 'https://api.frankfurter.dev/v2';

export type ExchangeRateFetchOptions = {
  /** Number of retries for network errors, timeouts, 429s and server errors. */
  retries?: number;
  /** Per-attempt request timeout. */
  timeoutMs?: number;
  /** Base delay for exponential backoff; zero is useful for deterministic tests. */
  retryDelayMs?: number;
};

/** Only currency codes and dates leave the server; no amounts or personal data. */
export async function fetchExchangeRates(
  base = 'EUR',
  quotes = ['USD', 'GBP', 'CHF'],
  date?: string,
  from?: string,
  options: ExchangeRateFetchOptions = {}
): Promise<ExchangeRate[]> {
  const query = new URLSearchParams({ base, quotes: quotes.join(',') });
  if (date) query.set('date', date);
  if (from) {
    query.set('from', from);
    query.set('to', new Date().toISOString().slice(0, 10));
  }
  const retries = Math.max(0, Math.min(3, Math.trunc(options.retries ?? 0)));
  const timeoutMs = options.timeoutMs ?? 5000;
  const retryDelayMs = options.retryDelayMs ?? 500;
  let response: Response | undefined;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      response = await fetch(`${API}/rates?${query}`, {
        signal: AbortSignal.timeout(timeoutMs),
        next: { revalidate: 3600 },
      });
    } catch {
      if (attempt === retries) throw new Error('EXCHANGE_RATE_UNAVAILABLE');
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** attempt));
      continue;
    }
    if (response?.ok) break;
    const retryableStatus = response?.status === 429 || (response?.status ?? 0) >= 500;
    if (!retryableStatus || attempt === retries) throw new Error('EXCHANGE_RATE_UNAVAILABLE');
    response = undefined;
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** attempt));
  }
  if (!response?.ok) throw new Error('EXCHANGE_RATE_UNAVAILABLE');
  const raw: unknown = await response.json().catch(() => {
    throw new Error('EXCHANGE_RATE_UNAVAILABLE');
  });
  const today = new Date().toISOString().slice(0, 10);
  const rows = (Array.isArray(raw) ? raw : []).filter((row): row is ExchangeRate => {
    if (!row || typeof row !== 'object') return false;
    const r = row as ExchangeRate;
    return (
      r.base === base &&
      quotes.includes(r.quote) &&
      typeof r.rate === 'number' &&
      Number.isFinite(r.rate) &&
      r.rate > 0 &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
      r.date <= (date ?? today) &&
      Number.isFinite(new Date(`${r.date}T00:00:00Z`).getTime()) &&
      new Date(`${r.date}T00:00:00Z`).toISOString().slice(0, 10) === r.date
    );
  });
  if (!rows.length) throw new Error('EXCHANGE_RATE_UNAVAILABLE');
  return rows;
}

export async function historicalPurchaseRate(currency: string, day: string): Promise<number> {
  if (currency === 'EUR') return 1;
  if (
    !['USD', 'GBP', 'CHF'].includes(currency) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    day > new Date().toISOString().slice(0, 10)
  )
    throw new Error('EXCHANGE_RATE_UNAVAILABLE');
  const rows = await fetchExchangeRates(currency, ['EUR'], day);
  const rate = rows.sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!rate) throw new Error('EXCHANGE_RATE_UNAVAILABLE');
  return rate.rate;
}
