import type { TimeSeriesEntry } from '@/lib/types/market-data.types';

const DAY_MS = 86_400_000;

/** Frankfurter publishes business-day rates. Allow weekends and holiday closures up to seven days. */
export function hasFxHistoryCoverage(now: Date, rows: readonly TimeSeriesEntry[]): boolean {
  const start = new Date(now);
  start.setUTCFullYear(start.getUTCFullYear() - 2);
  const days = [
    ...new Set(
      rows.flatMap(({ datetime }) => {
        if (!datetime || !/^\d{4}-\d{2}-\d{2}$/.test(datetime)) return [];
        const time = Date.parse(`${datetime}T00:00:00Z`);
        return Number.isFinite(time) &&
          new Date(time).toISOString().slice(0, 10) === datetime &&
          time <= now.getTime()
          ? [time]
          : [];
      })
    ),
  ].sort((a, b) => a - b);
  if (
    !days.length ||
    days[0]! > start.getTime() + 7 * DAY_MS ||
    days.at(-1)! < now.getTime() - 7 * DAY_MS
  )
    return false;
  return days.every((day, index) => index === 0 || day - days[index - 1]! <= 7 * DAY_MS);
}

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
  if (
    !fullHistory &&
    hasFxHistoryCoverage(now, cached) &&
    oldest &&
    oldest <= overlapStart &&
    latest &&
    latest >= overlapStart
  )
    return { from: overlapStart, latest };

  const start = new Date(now);
  start.setUTCFullYear(start.getUTCFullYear() - 2);
  return { from: start.toISOString().slice(0, 10), latest };
}
