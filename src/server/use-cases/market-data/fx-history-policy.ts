import type { TimeSeriesEntry } from '@/lib/types/market-data.types';

/** The caller passes normalized, valid cache observations. */
export function planFxHistory(now: Date, cached: readonly TimeSeriesEntry[], fullHistory = false) {
  const overlap = new Date(now);
  overlap.setUTCDate(overlap.getUTCDate() - 13); // Frankfurter includes both endpoints.
  const overlapStart = overlap.toISOString().slice(0, 10);
  let oldest: string | undefined;
  let latest: string | undefined;
  for (const { datetime } of cached) {
    if (!datetime) continue;
    if (!oldest || datetime < oldest) oldest = datetime;
    if (!latest || datetime > latest) latest = datetime;
  }

  // With no baseline or no overlap with the latest point, repair the history.
  if (!fullHistory && oldest && oldest <= overlapStart && latest && latest >= overlapStart)
    return { from: overlapStart, latest };

  const start = new Date(now);
  start.setUTCFullYear(start.getUTCFullYear() - 2);
  return { from: start.toISOString().slice(0, 10), latest };
}
