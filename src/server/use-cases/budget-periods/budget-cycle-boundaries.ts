import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import type { DbExecutor } from '@/server/repositories/db-executor';

export class BudgetCycleOverlapError extends Error {
  constructor() {
    super('periodOverlap');
    this.name = 'BudgetCycleOverlapError';
  }
}

interface ProposedCycle {
  start: string;
  end: string | null;
}

/** Must run after taking the owner's period lock and before any timeline write.
 * Dates are inclusive; gaps are valid but the same day cannot occupy two cycles. */
export async function assertBudgetCycleBoundaries(
  ownerId: string,
  windows: ProposedCycle[],
  excludedIds: string[],
  tx: DbExecutor
) {
  const overlap = (a: ProposedCycle, b: ProposedCycle) =>
    (a.end === null || b.start <= a.end) && (b.end === null || a.start <= b.end);
  for (const [index, window] of windows.entries()) {
    if (
      (window.end !== null && window.end < window.start) ||
      windows.slice(index + 1).some((other) => overlap(window, other))
    )
      throw new BudgetCycleOverlapError();
    if (
      await BudgetPeriodsRepository.hasOverlappingPeriod(
        ownerId,
        window.start,
        window.end,
        excludedIds,
        tx
      )
    )
      throw new BudgetCycleOverlapError();
  }
}
