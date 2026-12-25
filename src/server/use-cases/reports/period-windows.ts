import type { DateTime } from 'luxon';

/** Merge overlapping and adjacent calendar days without including gaps. */
export function mergePeriodWindows(periods: [DateTime, DateTime][]): [DateTime, DateTime][] {
  const sorted = [...periods].sort(([a], [b]) => a.toMillis() - b.toMillis());
  const windows: [DateTime, DateTime][] = [];
  for (const [start, end] of sorted) {
    const previous = windows.at(-1);
    if (previous && start.startOf('day') <= previous[1].startOf('day').plus({ days: 1 })) {
      if (end > previous[1]) previous[1] = end;
    } else {
      windows.push([start, end]);
    }
  }
  return windows;
}
