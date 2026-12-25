import { describe, expect, it } from 'vitest';
import { hasFxHistoryCoverage, planFxHistory } from './fx-history-policy';

const now = new Date('2026-12-20T14:00:00Z');
const rows = Array.from({ length: 731 }, (_, i) => ({
  datetime: new Date(Date.UTC(2024, 11, 20 + i)).toISOString().slice(0, 10),
  close: 1,
})).filter(({ datetime }) => ![0, 6].includes(new Date(datetime).getUTCDay()));

describe('FX coverage', () => {
  it('accepts weekends and repairs internal gaps or invalid dates', () => {
    expect(hasFxHistoryCoverage(now, rows)).toBe(true);
    const gap = rows.filter(({ datetime }) => !datetime.startsWith('2026-06'));
    expect(hasFxHistoryCoverage(now, gap)).toBe(false);
    expect(planFxHistory(now, gap).from).toBe('2024-12-20');
    expect(
      hasFxHistoryCoverage(now, [{ datetime: '2024-02-31', close: 1 }, ...rows.slice(-3)])
    ).toBe(false);
  });
});
