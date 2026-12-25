import { beforeEach, expect, it, vi } from 'vitest';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import type { DbExecutor } from '@/server/repositories/db-executor';
import { assertBudgetCycleBoundaries, BudgetCycleOverlapError } from './budget-cycle-boundaries';

vi.mock('@/server/repositories/budget-periods.repository', () => ({
  BudgetPeriodsRepository: { hasOverlappingPeriod: vi.fn() },
}));

const tx = {} as DbExecutor;
beforeEach(() => {
  vi.mocked(BudgetPeriodsRepository.hasOverlappingPeriod).mockReset().mockResolvedValue(false);
});

it('rejects reversed and overlapping inclusive windows before writing', async () => {
  await expect(
    assertBudgetCycleBoundaries('u', [{ start: '2026-03-02', end: '2026-03-01' }], [], tx)
  ).rejects.toBeInstanceOf(BudgetCycleOverlapError);
  await expect(
    assertBudgetCycleBoundaries(
      'u',
      [
        { start: '2026-03-01', end: '2026-03-31' },
        { start: '2026-03-31', end: null },
      ],
      [],
      tx
    )
  ).rejects.toBeInstanceOf(BudgetCycleOverlapError);
  expect(BudgetPeriodsRepository.hasOverlappingPeriod).not.toHaveBeenCalled();
});

it('allows adjacent days and gaps while checking persisted periods under the supplied lock', async () => {
  await expect(
    assertBudgetCycleBoundaries(
      'u',
      [
        { start: '2026-03-01', end: '2026-03-31' },
        { start: '2026-04-01', end: '2026-04-30' },
        { start: '2026-06-01', end: null },
      ],
      ['old'],
      tx
    )
  ).resolves.toBeUndefined();
  expect(BudgetPeriodsRepository.hasOverlappingPeriod).toHaveBeenCalledWith(
    'u',
    '2026-06-01',
    null,
    ['old'],
    tx
  );
  vi.mocked(BudgetPeriodsRepository.hasOverlappingPeriod).mockResolvedValue(true);
  await expect(
    assertBudgetCycleBoundaries('u', [{ start: '2026-06-01', end: null }], [], tx)
  ).rejects.toBeInstanceOf(BudgetCycleOverlapError);
});
