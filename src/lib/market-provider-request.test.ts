import { afterEach, expect, it, vi } from 'vitest';
import { createMarketRequestThrottle, fetchMarketJson } from './market-provider-request';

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

it('shares the scheduled request cadence across a failed attempt, retry and the next endpoint', async () => {
  vi.useFakeTimers({ now: 0 });
  const calledAt: number[] = [];
  const request = vi.fn(() => {
    calledAt.push(Date.now());
    return Promise.resolve(
      calledAt.length === 1 ? new Response('', { status: 503 }) : Response.json({ ok: true })
    );
  });
  vi.stubGlobal('fetch', request);
  const policy = {
    beforeRequest: createMarketRequestThrottle(8_000),
    retryDelayMs: 0,
    retries: 2,
    budgetMs: 28_000,
  };
  const timeSeries = fetchMarketJson('https://example.test/series', 0, policy);
  await vi.advanceTimersByTimeAsync(7_999);
  expect(calledAt).toEqual([0]);
  await vi.advanceTimersByTimeAsync(1);
  await timeSeries;
  const quote = fetchMarketJson('https://example.test/quote', 0, policy);
  await vi.advanceTimersByTimeAsync(8_000);
  await quote;
  expect(calledAt).toEqual([0, 8_000, 16_000]);
});

it('never sends a request after its signal is aborted while waiting for a slot', async () => {
  vi.useFakeTimers({ now: 0 });
  const request = vi.fn(() => Promise.resolve(Response.json({})));
  vi.stubGlobal('fetch', request);
  const controller = new AbortController();
  const beforeRequest = createMarketRequestThrottle(8_000);
  await fetchMarketJson('https://example.test/one', 0, { beforeRequest });
  const pending = fetchMarketJson('https://example.test/two', 0, {
    beforeRequest,
    signal: controller.signal,
  });
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  controller.abort();
  await rejected;
  await vi.advanceTimersByTimeAsync(8_000);
  expect(request).toHaveBeenCalledTimes(1);
});

it('preserves a 429 when the overall budget expires waiting for the retry slot', async () => {
  const request = vi.fn(() => Promise.resolve(new Response('', { status: 429 })));
  vi.stubGlobal('fetch', request);
  const beforeRequest = createMarketRequestThrottle(60_000);
  await expect(
    fetchMarketJson('https://example.test', 0, {
      beforeRequest,
      retries: 2,
      retryDelayMs: 0,
      budgetMs: 30,
    })
  ).rejects.toMatchObject({ status: 429 });
  expect(request).toHaveBeenCalledTimes(1);
});

it('preserves explicit cancellation rather than replacing it with an earlier 429', async () => {
  const request = vi.fn(() => Promise.resolve(new Response('', { status: 429 })));
  vi.stubGlobal('fetch', request);
  const controller = new AbortController();
  const beforeRequest = vi.fn(async () => {
    if (beforeRequest.mock.calls.length === 2) controller.abort();
  });
  await expect(
    fetchMarketJson('https://example.test', 0, {
      beforeRequest,
      retries: 2,
      retryDelayMs: 0,
      signal: controller.signal,
    })
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(request).toHaveBeenCalledTimes(1);
});

it('honors a successful retry after a transient 429 within budget', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 429 }))
    .mockResolvedValueOnce(Response.json({ quote: 12 }));
  vi.stubGlobal('fetch', request);
  await expect(
    fetchMarketJson('https://example.test', 0, {
      retries: 1,
      retryDelayMs: 0,
    })
  ).resolves.toEqual({ quote: 12 });
  expect(request).toHaveBeenCalledTimes(2);
});
