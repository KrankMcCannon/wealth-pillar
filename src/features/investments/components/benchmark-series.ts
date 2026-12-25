export interface BenchmarkPoint {
  datetime?: string | undefined;
  time?: string | undefined;
  date?: string | undefined;
  close: string | number;
}

/** Market closes use the provider's trading date, independent of browser timezone. */
export function normalizeBenchmarkSeries(rows: BenchmarkPoint[] | undefined) {
  const byDate = new Map<string, { date: string; close: number }>();
  for (const row of rows ?? []) {
    const raw = row.datetime ?? row.date ?? row.time ?? '';
    const date = /^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/.exec(raw.trim())?.[1];
    if (!date) continue;
    const parsed = new Date(`${date}T00:00:00Z`);
    const close = typeof row.close === 'string' && !row.close.trim() ? NaN : Number(row.close);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== date ||
      !Number.isFinite(close) ||
      close <= 0
    )
      continue;
    byDate.set(date, { date, close });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
