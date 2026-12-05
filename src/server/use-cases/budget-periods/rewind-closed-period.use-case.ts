import { financialDateKey as toDateOnlyString } from '@/lib/utils/financial-date';
import type { BudgetPeriod } from '@/lib/types';
import { assertBudgetCycleBoundaries } from './budget-cycle-boundaries';
import { withBudgetPeriodTransaction } from './budget-period-transaction';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { isSyntheticBudgetPeriodId } from './synthetic-active-period.logic';
import { revalidateTag } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache/config';
import { invalidateBudgetPeriodCaches } from '@/lib/utils/cache-utils';

export class RewindClosedPeriodError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'RewindClosedPeriodError';
  }
}

/** Chronologically previous persisted period (greatest start_date still before `period`). */
export function findPreviousPeriod(
  periods: BudgetPeriod[],
  period: BudgetPeriod
): BudgetPeriod | null {
  const start = toDateOnlyString(period.start_date);
  let best: BudgetPeriod | null = null;
  let bestStart = '';

  for (const candidate of periods) {
    if (candidate.id === period.id) continue;
    if (isSyntheticBudgetPeriodId(candidate.id)) continue;
    const candidateStart = toDateOnlyString(candidate.start_date);
    if (candidateStart >= start) continue;
    if (!best || candidateStart > bestStart) {
      best = candidate;
      bestStart = candidateStart;
    }
  }

  return best;
}

/** Chronologically next persisted period (smallest start_date still after `period`). */
export function findNextPeriod(periods: BudgetPeriod[], period: BudgetPeriod): BudgetPeriod | null {
  const start = toDateOnlyString(period.start_date);
  let best: BudgetPeriod | null = null;
  let bestStart = '';

  for (const candidate of periods) {
    if (candidate.id === period.id) continue;
    if (isSyntheticBudgetPeriodId(candidate.id)) continue;
    const candidateStart = toDateOnlyString(candidate.start_date);
    if (candidateStart <= start) continue;
    if (!best || candidateStart < bestStart) {
      best = candidate;
      bestStart = candidateStart;
    }
  }

  return best;
}

export interface RewindClosedPeriodResult {
  previousPeriod: BudgetPeriod;
  deletedPeriodId: string;
}

export async function rewindClosedPeriodUseCase(
  userId: string,
  periodId: string
): Promise<RewindClosedPeriodResult> {
  if (isSyntheticBudgetPeriodId(periodId)) {
    throw new RewindClosedPeriodError('syntheticPeriod');
  }

  const { period, previous, previousPeriod } = await withBudgetPeriodTransaction(
    userId,
    async (tx) => {
      const period = await BudgetPeriodsRepository.findById(periodId, tx);
      if (!period || period.user_id !== userId) {
        throw new RewindClosedPeriodError('periodNotFound');
      }
      if (!period.is_active || period.end_date != null) {
        throw new RewindClosedPeriodError('periodMustBeActive');
      }

      const periods = await BudgetPeriodsRepository.findByUser(userId, tx);
      const previous = findPreviousPeriod(periods, period);
      if (
        !previous ||
        previous.is_active ||
        !previous.end_date ||
        previous.group_id !== period.group_id
      ) {
        throw new RewindClosedPeriodError('noPreviousPeriod');
      }

      await assertBudgetCycleBoundaries(
        userId,
        [{ start: toDateOnlyString(previous.start_date), end: null }],
        [period.id, previous.id],
        tx
      );
      await BudgetPeriodsRepository.delete(periodId, tx);
      const previousPeriod = await BudgetPeriodsRepository.update(
        previous.id,
        {
          is_active: true,
          end_date: null,
          spendable_spent: null,
          reserve_saved: null,
          category_spending: {},
          snapshot_at: null,
        },
        tx
      );
      return { period, previous, previousPeriod };
    }
  );

  revalidateTag(CACHE_TAGS.USER_PREFERENCE(userId), 'max');
  invalidateBudgetPeriodCaches({ userId, periodId });
  invalidateBudgetPeriodCaches({ userId, periodId: previous.id });
  const groupId = period.group_id ?? previous.group_id;
  if (groupId) {
    revalidateTag(`group:${groupId}:budgets`, 'max');
    revalidateTag(`group:${groupId}:transactions`, 'max');
  }

  return {
    previousPeriod,
    deletedPeriodId: periodId,
  };
}
