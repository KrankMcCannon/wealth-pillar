import type { LedgerEntry as Transaction } from '@/server/ledger/aggregate';
import type { BudgetPeriod } from '@/lib/types';
import { isOpenBudgetCycle, parsePeriodDates } from '../shared/period.logic';
import { getFinancialLedgerUseCase } from '../transactions/get-transactions.use-case';

/** Financial calculations use the complete active-period ledger, independently of activity lists. */
export async function getBudgetPeriodTransactionsUseCase(
  groupId: string,
  userIds: string[],
  periods: Record<string, BudgetPeriod | null>,
  now = new Date()
): Promise<Transaction[]> {
  const windows = userIds.flatMap((id) => {
    const period = periods[id];
    return isOpenBudgetCycle(period) ? [parsePeriodDates(period, now)] : [];
  });
  if (!windows.length) return [];
  return getFinancialLedgerUseCase(
    groupId,
    new Date(Math.min(...windows.map(([start]) => start.toMillis()))),
    new Date(Math.max(...windows.map(([, end]) => end.toMillis())))
  );
}
