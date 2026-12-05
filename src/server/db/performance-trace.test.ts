import { afterEach, describe, expect, it, vi } from 'vitest';
import { headers } from 'next/headers';
import { performanceStage, startPerformanceStage, tracePerformance } from './performance-trace';

vi.mock('next/headers', () => ({ headers: vi.fn() }));
const requestId = '72945fd2-7158-4864-9549-2742b8aebd16';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(headers).mockReset();
});

describe('opt-in performance telemetry', () => {
  it('does not access request metadata or log when disabled', async () => {
    vi.stubEnv('WP_PERF_TELEMETRY', 'false');
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const task = Promise.resolve(42);
    expect(tracePerformance('session', () => task)).toBe(task);
    await expect(task).resolves.toBe(42);
    expect(headers).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });

  it('records only allowed timings and an outcome; isolates concurrent flows', async () => {
    vi.stubEnv('WP_PERF_TELEMETRY', 'true');
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_REGION', 'fra1');
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'a'.repeat(40));
    vi.mocked(headers).mockResolvedValue(new Headers({ 'x-wealth-request-id': requestId }));
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const secret = 'never record a description or amount';
    const result = await Promise.all([
      tracePerformance('reference-data', () =>
        performanceStage('used-categories', async () => secret)
      ),
      tracePerformance(
        'transaction-create',
        async () => {
          const finish = startPerformanceStage('tx.insert');
          finish();
          finish();
          return { error: secret };
        },
        (value) => Boolean(value.error)
      ),
    ]);
    expect(result).toEqual([secret, { error: secret }]);
    const raw = info.mock.calls.map(([line]) => line as string);
    expect(raw.join(' ')).not.toContain(secret);
    const value = raw.map((line) => JSON.parse(line));
    expect(value).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          requestId,
          flow: 'reference-data',
          outcome: 'completed',
          region: 'fra1',
          commit: 'a'.repeat(40),
          stagesMs: { 'used-categories': expect.any(Number) },
        }),
        expect.objectContaining({
          requestId,
          flow: 'transaction-create',
          outcome: 'rejected',
          stagesMs: { 'tx.insert': expect.any(Number) },
        }),
      ])
    );
  });

  it('ignores a malformed request header without changing the result', async () => {
    vi.stubEnv('WP_PERF_TELEMETRY', 'true');
    vi.mocked(headers).mockResolvedValue(
      new Headers({ 'x-wealth-request-id': 'raw private input' })
    );
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await expect(tracePerformance('session', async () => false)).resolves.toBe(false);
    expect(info).not.toHaveBeenCalled();
  });

  it('preserves thrown errors even if logging fails', async () => {
    vi.stubEnv('WP_PERF_TELEMETRY', 'true');
    vi.mocked(headers).mockResolvedValue(new Headers({ 'x-wealth-request-id': requestId }));
    vi.spyOn(console, 'info').mockImplementation(() => {
      throw new Error('logger failure');
    });
    const error = new Error('original failure');
    await expect(
      tracePerformance('session', async () => {
        throw error;
      })
    ).rejects.toBe(error);
  });
});
