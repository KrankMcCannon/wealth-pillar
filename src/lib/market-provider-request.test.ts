import { afterEach, expect, it, vi } from 'vitest';
import { fetchMarketJson } from './market-provider-request';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('does not retry a rate limit whose Retry-After exceeds the overall request budget', async () => {
  const request = vi
    .fn()
    .mockResolvedValue(new Response('', { status: 429, headers: { 'Retry-After': '60' } }));
  vi.stubGlobal('fetch', request);
  await expect(
    fetchMarketJson('https://example.test', 0, { retries: 2, budgetMs: 100 })
  ).rejects.toMatchObject({ status: 429 });
  expect(request).toHaveBeenCalledTimes(1);
});

it('retries a transient response but never retries malformed JSON', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ quote: 12 }))
    .mockResolvedValueOnce(new Response('broken'));
  vi.stubGlobal('fetch', request);
  const options = { retries: 2, retryDelayMs: 0 };
  await expect(fetchMarketJson('https://example.test', 0, options)).resolves.toEqual({ quote: 12 });
  await expect(fetchMarketJson('https://example.test', 0, options)).rejects.toMatchObject({
    status: 422,
  });
  expect(request).toHaveBeenCalledTimes(3);
});

it('ends a hanging response body on the same per-attempt timer as the headers', async () => {
  const request = vi.fn((_url: string, init: RequestInit) =>
    Promise.resolve({
      ok: true,
      json: () =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
        }),
    })
  );
  vi.stubGlobal('fetch', request);
  // AbortSignal.timeout itself is an unref'ed timer; keep the test process alive.
  const alive = setTimeout(() => {}, 250);
  try {
    await expect(
      fetchMarketJson('https://example.test', 0, { timeoutMs: 15, budgetMs: 200 })
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  } finally {
    clearTimeout(alive);
  }
});
