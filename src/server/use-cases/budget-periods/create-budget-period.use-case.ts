import type { LedgerEntry as Transaction } from '@/server/ledger/aggregate';
import type { Account, Budget, BudgetPeriod } from '@/lib/types';
import { toDateTime } from '@/lib/utils/date-utils';
import { withBudgetPeriodTransaction } from './budget-period-transaction';
import type { DbExecutor } from '@/server/repositories/db-executor';
import { UsersRepository } from '@/server/repositories/users.repository';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { invalidateBudgetPeriodCaches } from '@/lib/utils/cache-utils';
import type { DateTime } from 'luxon';
import { financialDateTime } from '@/lib/utils/financial-date';
import { assertBudgetCycleBoundaries, BudgetCycleOverlapError } from './budget-cycle-boundaries';
import {
  computePeriodLiquidityAmounts,
  periodToDateWindow,
  snapshotFieldsFromAmounts,
} from './period-amounts.logic';
import { loadPeriodLiquidityData } from './load-period-liquidity-data';
import { getBudgetsByUserUseCase } from '../budgets/get-budgets.use-case';
import { categoryKeysFromBudgets, toBudgetsSnapshot } from './period-budgets.logic';

const validateNewPeriod = (userId: string, startDate: string | Date): DateTime => {
  if (!userId) throw new Error('User ID is required');
  if (!startDate) throw new Error('Start date is required');

  const startDt = financialDateTime(startDate);
  if (typeof startDate === 'string' && startDt.toISODate() !== startDate)
    throw new Error('Invalid start date format');

  const today = financialDateTime(new Date()).startOf('day');

  if (startDt.startOf('day') > today) {
    throw new Error('Budget period cannot start in the future');
  }

  return startDt.startOf('day');
};

async function snapshotAndDeactivateActive(
  active: BudgetPeriod,
  endDate: string,
  transactions: Transaction[],
  accounts: Account[],
  budgets: Budget[],
  executor: DbExecutor
): Promise<void> {
  const closedPeriod: BudgetPeriod = {
    ...active,
    end_date: endDate,
    is_active: false,
  };

  const window = periodToDateWindow(closedPeriod);

  const amounts = computePeriodLiquidityAmounts(
    transactions,
    accounts,
    window,
    active.user_id,
    categoryKeysFromBudgets(budgets),
    budgets
  );

  await BudgetPeriodsRepository.update(
    active.id,
    {
      is_active: false,
      end_date: endDate,
      ...snapshotFieldsFromAmounts(amounts),
      budgets_snapshot: toBudgetsSnapshot(budgets, active.start_date),
    },
    executor
  );
}

export const createBudgetPeriodUseCase = async (
  userId: string,
  startDate: string | Date
): Promise<BudgetPeriod> => {
  const startDt = validateNewPeriod(userId, startDate);

  const newPeriod = await withBudgetPeriodTransaction(userId, async (tx) => {
    const user = await UsersRepository.findById(userId, tx);
    if (!user) throw new Error('User not found');
    if (!user.group_id) throw new Error('User has no group');
    const active = await BudgetPeriodsRepository.findActiveByUser(userId, tx);
    if (active?.group_id && active.group_id !== user.group_id) throw new BudgetCycleOverlapError();

    await assertBudgetCycleBoundaries(
      userId,
      [
        {
          start: active ? financialDateTime(active.start_date).toISODate()! : startDt.toISODate()!,
          end: null,
        },
      ],
      active ? [active.id] : [],
      tx
    );

    if (active) {
      const activeStart = toDateTime(active.start_date);

      if (!activeStart) {
        throw new Error('Current budget period has an invalid start date');
      }

      if (startDt <= activeStart.startOf('day')) {
        throw new Error('New budget period must start after the current period');
      }

      const dayBeforeStart = startDt.minus({ days: 1 }).toISODate();

      if (!dayBeforeStart) {
        throw new Error('Invalid budget period closing date');
      }

      const budgets = (await getBudgetsByUserUseCase(userId, tx)).filter(
        (budget) => budget.group_id === user.group_id
      );
      const { transactions, accounts } = await loadPeriodLiquidityData(
        user.group_id,
        userId,
        periodToDateWindow({ ...active, end_date: dayBeforeStart }),
        tx
      );
      await snapshotAndDeactivateActive(
        active,
        dayBeforeStart,
        transactions,
        accounts,
        budgets,
        tx
      );
    }

    return BudgetPeriodsRepository.create(
      {
        user_id: userId,
        group_id: user.group_id,
        start_date: startDt.toISODate() as string,
        end_date: null,
        is_active: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
      tx
    );
  });

  invalidateBudgetPeriodCaches({ userId });

  return newPeriod;
};
