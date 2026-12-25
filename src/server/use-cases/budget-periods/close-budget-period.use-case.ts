import type { BudgetPeriod } from '@/lib/types';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { revalidateTag } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache/config';
import { invalidateBudgetPeriodCaches } from '@/lib/utils/cache-utils';
import { getBudgetsByUserUseCase } from '../budgets/get-budgets.use-case';
import {
  computePeriodLiquidityAmounts,
  periodToDateWindow,
  snapshotFieldsFromAmounts,
} from './period-amounts.logic';
import { loadPeriodLiquidityData } from './load-period-liquidity-data';
import { categoryKeysFromBudgets, toBudgetsSnapshot } from './period-budgets.logic';
import { assertBudgetCycleBoundaries } from './budget-cycle-boundaries';
import { financialDateKey } from '@/lib/utils/financial-date';
import { withBudgetPeriodTransaction } from './budget-period-transaction';

export class CloseBudgetPeriodError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'CloseBudgetPeriodError';
  }
}

export const closeBudgetPeriodUseCase = async (
  userId: string,
  periodId: string,
  endDate: string | Date
): Promise<BudgetPeriod | null> => {
  let endDateStr: string;
  try {
    endDateStr = financialDateKey(endDate);
    if (typeof endDate === 'string' && endDateStr !== endDate) {
      throw new Error('Expected accounting date');
    }
  } catch {
    throw new CloseBudgetPeriodError('invalidEndDate');
  }
  if (endDateStr > financialDateKey(new Date())) {
    throw new CloseBudgetPeriodError('invalidEndDate');
  }

  const closedPeriod = await withBudgetPeriodTransaction(userId, async (tx) => {
    const period = await BudgetPeriodsRepository.findById(periodId, tx);
    if (!period || period.user_id !== userId) {
      throw new CloseBudgetPeriodError('periodNotFound');
    }
    if (!period.is_active || period.end_date != null) {
      throw new CloseBudgetPeriodError('periodNotOpen');
    }

    if (endDateStr < financialDateKey(period.start_date)) {
      throw new CloseBudgetPeriodError('invalidEndDate');
    }
    await assertBudgetCycleBoundaries(
      userId,
      [{ start: financialDateKey(period.start_date), end: endDateStr }],
      [period.id],
      tx
    );
    const closingPeriod: BudgetPeriod = { ...period, end_date: endDateStr, is_active: false };
    const window = periodToDateWindow(closingPeriod);

    const [liquidity, budgets] = await Promise.all([
      loadPeriodLiquidityData(period.group_id, userId, window, tx),
      getBudgetsByUserUseCase(userId, tx),
    ]);
    const { transactions, accounts } = liquidity;

    const amounts = computePeriodLiquidityAmounts(
      transactions,
      accounts,
      window,
      userId,
      categoryKeysFromBudgets(budgets),
      budgets
    );

    return BudgetPeriodsRepository.update(
      periodId,
      {
        end_date: endDateStr,
        is_active: false,
        ...snapshotFieldsFromAmounts(amounts),
        budgets_snapshot: toBudgetsSnapshot(budgets, period.start_date),
      },
      tx
    );
  });

  revalidateTag(CACHE_TAGS.USER_PREFERENCE(userId), 'max');
  invalidateBudgetPeriodCaches({ userId, periodId });

  return closedPeriod;
};
