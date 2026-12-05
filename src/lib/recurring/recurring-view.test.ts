import { describe, it, expect } from 'vitest';
import type { RecurringTransactionSeries } from '@/lib/types';
import { buildRecurringView } from './recurring-view';
import { financialDateTime } from '@/lib/utils/financial-date';

const reference = financialDateTime('2026-12-05T23:15:00Z');

function createSeries(
  overrides: Partial<RecurringTransactionSeries> & Pick<RecurringTransactionSeries, 'id'>
): RecurringTransactionSeries {
  return {
    description: overrides.description ?? 'Test series',
    amount: overrides.amount ?? 100,
    type: overrides.type ?? 'expense',
    category: overrides.category ?? 'food',
    frequency: overrides.frequency ?? 'monthly',
    user_ids: overrides.user_ids ?? ['user-1'],
    account_id: overrides.account_id ?? 'account-1',
    start_date: overrides.start_date ?? '2024-01-01',
    end_date: overrides.end_date ?? null,
    due_day: overrides.due_day ?? 1,
    is_active: overrides.is_active ?? true,
    total_executions: overrides.total_executions ?? 0,
    created_at: overrides.created_at ?? '2024-01-01T00:00:00Z',
    updated_at: overrides.updated_at ?? '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('buildRecurringView', () => {
  it('filters by selected user and uses the accounting day across midnight UTC', () => {
    const series = [
      createSeries({ id: 'upcoming', user_ids: ['user-1'], due_day: 9 }),
      createSeries({ id: 'other-user', user_ids: ['user-2'] }),
    ];

    const view = buildRecurringView(series, { selectedUserId: 'user-1', reference });

    expect(view.visibleSeriesCount).toBe(1);
    expect(view.filteredSeries).toHaveLength(1);
    expect(view.filteredSeries[0]?.id).toBe('upcoming');
    expect(view.filteredSeries[0]?.daysUntilDue).toBe(3);
    expect(view.filteredSeries[0]?.nextExecutionDate).toBe('2026-12-09');
  });

  it('sorts by due date and splits upcoming from later monthly/yearly', () => {
    const series = [
      createSeries({ id: 'upcoming', due_day: 9 }),
      createSeries({ id: 'due', due_day: 6 }),
      createSeries({ id: 'overdue', frequency: 'once', start_date: '2026-12-04' }),
      createSeries({ id: 'laterMonthly', due_day: 24 }),
      createSeries({ id: 'laterYearly', frequency: 'yearly' }),
      createSeries({ id: 'paused', is_active: false, due_day: 11 }),
    ];

    const view = buildRecurringView(series, { reference });

    expect(view.filteredSeries.map((item) => item.id)).toEqual([
      'overdue',
      'due',
      'upcoming',
      'paused',
      'laterMonthly',
      'laterYearly',
    ]);
    expect(view.upcomingSeries.map((item) => item.id)).toEqual(['overdue', 'due', 'upcoming']);
    expect(view.monthlySeries.map((item) => item.id)).toEqual(['laterMonthly']);
    expect(view.yearlySeries.map((item) => item.id)).toEqual(['laterYearly']);
    expect(view.pausedSeries.map((item) => item.id)).toEqual(['paused']);
    expect(view.pausedCount).toBe(1);
  });

  it('applies maxItems after sort', () => {
    const series = [
      createSeries({ id: 'overdue', frequency: 'once', start_date: '2026-12-04' }),
      createSeries({ id: 'due', due_day: 6 }),
      createSeries({ id: 'upcoming', due_day: 9 }),
    ];

    const view = buildRecurringView(series, { maxItems: 2, reference });

    expect(view.filteredSeries).toHaveLength(2);
    expect(view.filteredSeries.map((item) => item.id)).toEqual(['overdue', 'due']);
  });

  it('does not show an already recorded occurrence in the upcoming window', () => {
    const series = createSeries({
      id: 'weekly',
      frequency: 'weekly',
      due_day: 7,
      recorded_dates: ['2026-12-06'],
    });
    const view = buildRecurringView([series], { reference });
    expect(view.filteredSeries[0]).toMatchObject({ scheduleStatus: 'recorded', daysUntilDue: 7 });
    expect(view.upcomingSeries).toHaveLength(0);
  });

  it('uses the same reference for forecasts and monthly totals', () => {
    const series = createSeries({ id: 'starts-after-reference', start_date: '2026-12-08' });
    const view = buildRecurringView([series], { reference });
    expect(view.activeSeries).toHaveLength(1);
    expect(view.monthlyTotals.totalExpenses).toBe(0);
  });

  it('computes monthly totals from active series only', () => {
    const series = [
      createSeries({ id: 'upcoming', type: 'income', amount: 1200 }),
      createSeries({ id: 'paused', type: 'expense', amount: 600, is_active: false }),
    ];

    const view = buildRecurringView(series, { reference });

    expect(view.monthlyTotals.totalIncome).toBe(1200);
    expect(view.monthlyTotals.totalExpenses).toBe(0);
    expect(view.totalMonthlyRecurring).toBe(1200);
  });

  it('computes totalMonthlyRecurring as net monthly amount (income - expense)', () => {
    const series = [
      createSeries({ id: 'inc', type: 'income', amount: 1500 }),
      createSeries({ id: 'exp', type: 'expense', amount: 400 }),
    ];

    const view = buildRecurringView(series, { reference });

    expect(view.monthlyTotals.totalIncome).toBe(1500);
    expect(view.monthlyTotals.totalExpenses).toBe(400);
    expect(view.totalMonthlyRecurring).toBe(1100);
  });
});
