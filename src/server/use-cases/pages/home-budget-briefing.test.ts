import { describe, expect, it } from 'vitest';
import type { BudgetPeriod, User, UserBudgetSummary } from '@/lib/types';
import { buildHomeBudgetBriefing } from './home-budget-briefing';

describe('Home budget briefing', () => {
  it('limits each perspective to its highest-utilization active envelopes', () => {
    const progress = (id: string, percentage: number) => ({
      id,
      description: id,
      percentage,
      amount: 100,
      spent: percentage,
      remaining: 100 - percentage,
      categories: ['not-needed-on-home'],
      transactionCount: 2,
    });
    const summary = (id: string, options: Partial<UserBudgetSummary>): UserBudgetSummary => ({
      user: { id, name: id, email: 'not-needed-on-home' } as User,
      activePeriod: { end_date: '2026-12-10' } as BudgetPeriod,
      periodStart: null,
      periodEnd: null,
      budgets: [],
      totalBudget: 0,
      totalSpent: 0,
      totalRemaining: 0,
      overallPercentage: 0,
      ...options,
    });
    const result = buildHomeBudgetBriefing(
      {
        a: summary('a', {
          budgets: [
            progress('A1', 17),
            progress('A2', 140),
            progress('A3', 91),
            progress('A4', 21),
          ],
        }),
        b: summary('b', { budgets: [progress('B1', 100), progress('B2', 98)] }),
        c: summary('c', { activePeriod: undefined, budgets: [progress('C1', 300)] }),
      },
      ['a', 'b', 'c']
    );
    expect(result.all.map(({ id }) => id)).toEqual(['A2', 'B1', 'B2']);
    expect(result.byUserId.a?.map(({ id }) => id)).toEqual(['A2', 'A3', 'A4']);
    expect(result.byUserId.c).toEqual([]);
    expect(result.all[0]).toEqual({
      id: 'A2',
      description: 'A2',
      percentage: 140,
      remaining: -40,
      ownerName: 'a',
      periodEnd: '2026-12-10',
    });
  });
});
