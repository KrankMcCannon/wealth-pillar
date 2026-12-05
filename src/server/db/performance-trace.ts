import { AsyncLocalStorage } from 'node:async_hooks';
import { headers } from 'next/headers';

const FLOWS = [
  'session',
  'reference-data',
  'recorded-ledger',
  'category-management',
  'transaction-create',
] as const;
const STAGES = [
  'auth',
  'preferences',
  'currency',
  'members',
  'accounts',
  'categories',
  'used-categories',
  'ledger',
  'tx.total',
  'tx.group-lock',
  'tx.actor-lock',
  'tx.claim',
  'tx.authorization',
  'tx.insert',
  'tx.balance-write',
  'tx.balance-read',
  'tx.receipt',
  'tx.settle',
  'tx.after-commit',
] as const;
type Flow = (typeof FLOWS)[number];
type Stage = (typeof STAGES)[number];
type State = { stages: Partial<Record<Stage, number>> };
const state = new AsyncLocalStorage<State>();
const seen = new Set<Flow>();
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const round = (ms: number) => Math.round(ms * 10) / 10;

/** Browser-controlled labels, resource IDs, inputs, and error messages never enter the record. */
export function startPerformanceStage(stage: Stage): () => void {
  const active = state.getStore();
  if (!active || !STAGES.includes(stage)) return () => {};
  const start = performance.now();
  let recorded = false;
  return () => {
    if (recorded) return;
    recorded = true;
    active.stages[stage] = (active.stages[stage] ?? 0) + performance.now() - start;
  };
}

export async function performanceStage<T>(stage: Stage, work: () => Promise<T>): Promise<T> {
  const end = startPerformanceStage(stage);
  try {
    return await work();
  } finally {
    end();
  }
}

export function tracePerformance<T>(
  flow: Flow,
  work: () => Promise<T>,
  rejected?: (result: T) => boolean
): Promise<T> {
  if (process.env.WP_PERF_TELEMETRY !== 'true' || !FLOWS.includes(flow)) return work();
  return run();
  async function run() {
    // Do not synthesize a request ID for builds, tasks or requests outside Proxy.
    let requestId: string | null;
    try {
      requestId = (await headers()).get('x-wealth-request-id');
    } catch {
      return work();
    }
    if (!requestId || !uuid.test(requestId)) return work();
    const firstInRuntimeForFlow = !seen.has(flow);
    seen.add(flow);
    const active: State = { stages: {} };
    const start = performance.now();
    let outcome: 'completed' | 'rejected' | 'threw' = 'threw';
    try {
      const result = await state.run(active, work);
      try {
        outcome = rejected?.(result) ? 'rejected' : 'completed';
      } catch {
        outcome = 'completed';
      }
      return result;
    } finally {
      try {
        const vercel = process.env.VERCEL === '1';
        const region = vercel ? process.env.VERCEL_REGION : process.env.AWS_REGION;
        const commit = vercel ? process.env.VERCEL_GIT_COMMIT_SHA : process.env.COMMIT_REF;
        // eslint-disable-next-line no-console -- opt-in allowlisted performance record
        console.info(
          JSON.stringify({
            event: 'wp.performance.v1',
            requestId,
            commit: commit && /^[a-f0-9]{40}$/i.test(commit) ? commit : null,
            flow,
            durationMs: round(performance.now() - start),
            outcome,
            firstInRuntimeForFlow,
            region:
              region &&
              (vercel ? /^[a-z]{3}\d+$/.test(region) : /^[a-z]{2}(?:-[a-z]+)+-\d+$/.test(region))
                ? region
                : null,
            stagesMs: Object.fromEntries(
              Object.entries(active.stages).map(([key, ms]) => [key, round(ms)])
            ),
          })
        );
      } catch {
        // Logging cannot change a page, a successful receipt or an exception.
      }
    }
  }
}
