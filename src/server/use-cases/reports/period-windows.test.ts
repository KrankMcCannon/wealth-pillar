import { DateTime } from 'luxon';
import { expect, it } from 'vitest';
import { mergePeriodWindows } from './period-windows';

const window = (start: string, end: string): [DateTime, DateTime] => [
  DateTime.fromISO(start, { zone: 'Europe/Rome' }).startOf('day'),
  DateTime.fromISO(end, { zone: 'Europe/Rome' }).endOf('day'),
];

it('merges overlapping and adjacent days while preserving gaps across DST', () => {
  const result = mergePeriodWindows([
    window('2026-03-30', '2026-04-02'),
    window('2026-04-05', '2026-04-07'),
    window('2026-03-27', '2026-03-29'),
    window('2026-03-28', '2026-03-30'),
  ]);
  expect(result.map(([start, end]) => [start.toISODate(), end.toISODate()])).toEqual([
    ['2026-03-27', '2026-04-02'],
    ['2026-04-05', '2026-04-07'],
  ]);
});
