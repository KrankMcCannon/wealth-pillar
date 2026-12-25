import { expect, it } from 'vitest';
import { normalizeBenchmarkSeries } from './benchmark-series';

it('normalizes and orders mixed date fields for the chart and its table', () => {
  expect(
    normalizeBenchmarkSeries([
      { date: '2024-01-03T00:00:00Z', close: '12' },
      { time: '2024-01-01 00:00:00', close: 10 },
      { datetime: '2024-01-02', close: 11 },
    ])
  ).toEqual([
    { date: '2024-01-01', close: 10 },
    { date: '2024-01-02', close: 11 },
    { date: '2024-01-03', close: 12 },
  ]);
});

it('omits invalid observations and keeps the last supplied close for a day', () => {
  expect(
    normalizeBenchmarkSeries([
      { date: '2024-02-31', close: 4 },
      { date: '2024-02-01', close: '' },
      { date: '2024-02-02', close: 0 },
      { date: '2024-02-03', close: 5 },
      { datetime: '2024-02-03', close: 6 },
    ])
  ).toEqual([{ date: '2024-02-03', close: 6 }]);
});
