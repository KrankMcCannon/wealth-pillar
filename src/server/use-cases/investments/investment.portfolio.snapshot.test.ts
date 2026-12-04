import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildPortfolioHistory,
  buildPortfolioHistoryWithSnapshots,
  type SeriesIndex,
} from './investment.portfolio.logic';
import type { investments } from '@/server/db/schema';

type InvestmentRow = typeof investments.$inferSelect;

function row(overrides: Partial<InvestmentRow> = {}): InvestmentRow {
  return {
    id: 'inv-1',
    user_id: 'user-1',
    name: 'Test ETF',
    symbol: 'AAA',
    amount: '1000',
    shares_acquired: '2',
    currency: 'EUR',
    currency_rate: '1',
    tax_paid: '10',
    net_earn: '0',
    created_at: new Date('2024-01-01T12:00:00Z'),
    updated_at: new Date('2024-01-01T12:00:00Z'),
    ...overrides,
  };
}

describe('buildPortfolioHistoryWithSnapshots', () => {
  const seriesIndex: SeriesIndex = {
    AAA: [
      { date: '2024-01-01', close: 10 },
      { date: '2024-01-02', close: 12 },
    ],
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-03T18:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('sums users from the same input without mutating it', () => {
    const rows = [row(), row({ id: 'inv-2', user_id: 'user-2', shares_acquired: '3' })];
    const snapshots = Object.freeze([]);
    const run = () =>
      buildPortfolioHistoryWithSnapshots(['user-1', 'user-2'], rows, seriesIndex, snapshots);
    expect(run()).toEqual(buildPortfolioHistory(rows, seriesIndex));
    expect(run().find((point) => point.date === '2024-01-02')?.value).toBe(60);
  });

  it('retains the persisted history outside the quote window and recalculates covered days', () => {
    const snapshots = [
      { user_id: 'user-1', snapshot_date: '2024-01-01', value: '19.99' },
      { user_id: 'user-1', snapshot_date: '2024-01-02', value: '24' },
    ];
    const quoteWindow = { AAA: [{ date: '2024-01-02', close: 12 }] };
    const history = buildPortfolioHistoryWithSnapshots(
      ['user-1'],
      [row({ shares_acquired: '12' })],
      quoteWindow,
      snapshots
    );
    expect(history.find((point) => point.date === '2024-01-01')?.value).toBe(19.99);
    expect(history.find((point) => point.date === '2024-01-02')?.value).toBe(144);
  });

  it('does not expose a partial grouped snapshot', () => {
    const result = buildPortfolioHistoryWithSnapshots(
      ['user-1', 'user-2'],
      [row(), row({ id: 'missing', user_id: 'user-2', symbol: 'MISSING' })],
      seriesIndex,
      [{ user_id: 'user-1', snapshot_date: '2024-01-02', value: '24' }]
    );
    expect(result).toEqual([]);
  });
});
