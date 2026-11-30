import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Budget } from '@/lib/types';

vi.mock('@/server/repositories/budgets.repository', () => ({
  BudgetsRepository: {
    getById: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/server/repositories/budget-periods.repository', () => ({
  BudgetPeriodsRepository: {
    update: vi.fn(),
  },
}));

vi.mock('@/lib/utils/cache-utils', () => ({
  invalidateBudgetCaches: vi.fn(),
}));

const executor = vi.hoisted(() => ({}));
vi.mock('@/server/repositories/db-executor', () => ({
  financialTransaction: (work: (tx: unknown) => Promise<unknown>) => work(executor),
}));

import { BudgetsRepository } from '@/server/repositories/budgets.repository';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { invalidateBudgetCaches } from '@/lib/utils/cache-utils';
import { updateBudgetUseCase } from './update-budget.use-case';
import { BudgetCategoryConflictError } from './budget-category-conflict';

const existing: Budget = {
  id: 'b1',
  description: 'Food',
  amount: 200,
  type: 'monthly',
  icon: null,
  categories: ['food'],
  user_id: 'u1',
  group_id: 'g1',
  created_at: '',
  updated_at: '',
};

const updated: Budget = { ...existing, amount: 250, description: 'Groceries' };

describe('updateBudgetUseCase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(BudgetsRepository.getById).mockResolvedValue(existing);
    vi.mocked(BudgetsRepository.update).mockResolvedValue(updated);
  });

  it('writes the live budget row and expires caches before returning', async () => {
    const result = await updateBudgetUseCase('b1', { description: 'Groceries', amount: 250 });

    expect(result).toEqual(updated);
    expect(BudgetsRepository.update).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ description: 'Groceries', amount: '250' }),
      executor,
      undefined
    );
    expect(BudgetPeriodsRepository.update).not.toHaveBeenCalled();
    expect(invalidateBudgetCaches).toHaveBeenCalledWith({
      budgetId: 'b1',
      userId: 'u1',
      groupId: 'g1',
    });
  });

  it('maps a concurrent category collision to a domain error', async () => {
    vi.mocked(BudgetsRepository.update).mockRejectedValueOnce({
      code: '23505',
      constraint: 'budget_categories_user_category_key',
    });

    await expect(updateBudgetUseCase('b1', { categories: ['transport'] })).rejects.toBeInstanceOf(
      BudgetCategoryConflictError
    );
    expect(invalidateBudgetCaches).not.toHaveBeenCalled();
  });
});
