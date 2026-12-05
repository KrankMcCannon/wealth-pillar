import { describe, expect, it } from 'vitest';
import type { Budget, BudgetPeriod } from '@/lib/types';
import { readActiveEnvelopeComparison, readFrozenBudgetSnapshot } from './frozen-budget-snapshot';

const budget: Budget = {
  id: 'b1',
  description: 'Food',
  icon: null,
  type: 'monthly',
  amount: 100,
  user_id: 'u1',
  group_id: 'g1',
  categories: ['food', 'refund'],
  created_at: '2024-01-01',
  updated_at: '2024-01-01',
};
const closed = {
  id: 'p1',
  user_id: 'u1',
  group_id: 'g1',
  is_active: false,
  start_date: '2026-03-01',
  end_date: '2026-03-31',
  snapshot_at: '2026-04-01T00:00:00Z',
  spendable_spent: '68.45',
  category_spending: { food: 75.5, refund: -7.05 },
  budgets_snapshot: [budget],
} as unknown as BudgetPeriod;
const current = { id: 'p2', start: '2026-04-01', end: '2026-05-01' };

describe('saved envelope comparisons', () => {
  it('uses the same ID across a rename and reconciles exact signed snapshot spend', () => {
    const result = readActiveEnvelopeComparison(
      { ...budget, description: 'Groceries', amount: 120 },
      70.99,
      current,
      [closed]
    );
    expect(result).toMatchObject({
      kind: 'compared',
      data: {
        currentEnvelope: { name: 'Groceries', spent: 70.99 },
        previousEnvelope: { name: 'Food', spent: 68.45 },
        spendDelta: 2.54,
        limitDelta: 20,
      },
    });
  });

  it('does not infer identity or skip the immediately preceding cycle', () => {
    expect(
      readActiveEnvelopeComparison({ ...budget, id: 'new-id' }, 12, current, [closed])
    ).toEqual({ kind: 'differentEnvelope' });
    expect(
      readActiveEnvelopeComparison(budget, 12, current, [
        { ...closed, budgets_snapshot: null },
        closed,
      ])
    ).toEqual({ kind: 'missing' });
    expect(
      readActiveEnvelopeComparison(budget, 12, current, [closed, { ...closed, id: 'p0' }])
    ).toEqual({ kind: 'unverified' });
  });

  it('shows both recorded figures without a spending delta after a category change or differing duration', () => {
    expect(
      readActiveEnvelopeComparison({ ...budget, categories: ['other'] }, 12, current, [closed])
    ).toMatchObject({ data: { categorySetChanged: true, spendDelta: null } });
    expect(
      readActiveEnvelopeComparison(budget, 12, { ...current, end: '2026-04-15' }, [closed])
    ).toMatchObject({ data: { differentLengths: true, spendDelta: null } });
  });

  it.each([
    { group_id: 'foreign' },
    { spendable_spent: 19 },
    { budgets_snapshot: [{ ...budget, user_id: 'different' }] },
    { budgets_snapshot: [{ ...budget, amount: null }] },
    { budgets_snapshot: [{ ...budget, updated_at: '2026-04-02T00:00:00Z' }] },
    { budgets_snapshot: [budget, { ...budget, id: 'b2' }] },
    { category_spending: { food: '75.5005', refund: -7.05 } },
  ])('does not invent a saved figure for an incoherent snapshot: %o', (patch) => {
    expect(readFrozenBudgetSnapshot({ ...closed, ...patch } as BudgetPeriod, 'g1')).toEqual({
      kind: 'unverified',
    });
  });

  it('distinguishes an empty but verified snapshot from missing data', () => {
    expect(
      readFrozenBudgetSnapshot(
        { ...closed, budgets_snapshot: [], category_spending: {}, spendable_spent: 0 },
        'g1'
      )
    ).toMatchObject({ kind: 'saved', rows: [] });
    expect(readFrozenBudgetSnapshot({ ...closed, budgets_snapshot: null }, 'g1')).toEqual({
      kind: 'missing',
    });
  });
});
