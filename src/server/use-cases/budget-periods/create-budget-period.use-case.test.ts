import { afterEach, describe, expect, it, vi } from 'vitest';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { createBudgetPeriodUseCase } from './create-budget-period.use-case';

vi.mock('./budget-period-transaction', () => ({
  withBudgetPeriodTransaction: vi.fn(async (_userId, transactionWork) => transactionWork({})),
}));
vi.mock('./budget-cycle-boundaries', () => ({
  assertBudgetCycleBoundaries: vi.fn(),
  BudgetCycleOverlapError: class BudgetCycleOverlapError extends Error {},
}));
vi.mock('@/server/repositories/users.repository', () => ({
  UsersRepository: { findById: vi.fn(async () => ({ group_id: 'group-1' })) },
}));
vi.mock('@/server/repositories/budget-periods.repository', () => ({
  BudgetPeriodsRepository: {
    findActiveByUser: vi.fn(async () => null),
    create: vi.fn(async (data) => data),
  },
}));
vi.mock('@/lib/utils/cache-utils', () => ({ invalidateBudgetPeriodCaches: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('createBudgetPeriodUseCase date validation', () => {
  it('accepts today and earlier dates at the Rome calendar boundary', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-09T23:30:00.000Z')); // December 10 in Rome

    await createBudgetPeriodUseCase('user-1', '2026-12-10');
    await createBudgetPeriodUseCase('user-1', '2026-12-09');

    expect(
      vi.mocked(BudgetPeriodsRepository.create).mock.calls.map(([input]) => input.start_date)
    ).toEqual(['2026-12-10', '2026-12-09']);
  });

  it('rejects future and invalid dates before writing', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-09T23:30:00.000Z'));

    await expect(createBudgetPeriodUseCase('user-1', '2026-12-11')).rejects.toThrow(
      'Budget period cannot start in the future'
    );
    await expect(createBudgetPeriodUseCase('user-1', '2026-02-30')).rejects.toThrow();
    await expect(createBudgetPeriodUseCase('user-1', new Date(NaN))).rejects.toThrow();
    expect(BudgetPeriodsRepository.create).not.toHaveBeenCalled();
  });
});
