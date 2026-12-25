import type { DbExecutor } from '@/server/repositories/db-executor';
import type { LedgerEntry as Transaction } from '@/server/ledger/aggregate';
import { financialDateTime, financialDateKey } from '@/lib/utils/financial-date';
import type { Account, Budget, BudgetPeriod, User } from '@/lib/types';
import { formatDateShort, toDateString, toDateTime } from '@/lib/utils';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { CategoriesRepository } from '@/server/repositories/categories.repository';
import { ReportContributionsRepository } from '@/server/repositories/report-contributions.repository';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';
import { UsersRepository } from '@/server/repositories/users.repository';
import { resolvePeriodBudgets } from '@/server/use-cases/budget-periods/period-budgets.logic';
import { addSyntheticActivePeriod } from '@/server/use-cases/budget-periods/synthetic-active-period.logic';
import { calculateEnvelopePeriodTotals } from '@/server/use-cases/budgets/budget.logic';
import { getBudgetsByGroupUseCase } from '@/server/use-cases/budgets/get-budgets.use-case';
import { parsePeriodDates } from '@/server/use-cases/shared/period.logic';
import type { DateWindow } from './report.logic';
import { mergePeriodWindows } from './period-windows';

/** Spent vs allocation: live envelope spend (income/expense and categorized transfers). */
export interface ReportPeriodSummary {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  spendableSpent: number;
  allocated: number;
  remaining: number;
  userId: string;
  /** True when the period has no end date (open / synthetic “Present”). */
  isOpen: boolean;
}

function liveBudgetsByUserId(budgets: Budget[]): Map<string, Budget[]> {
  const map = new Map<string, Budget[]>();
  for (const budget of budgets) {
    const list = map.get(budget.user_id);
    if (list) list.push(budget);
    else map.set(budget.user_id, [budget]);
  }
  return map;
}

export interface UserAccountFlow {
  accountType: string;
  balance: number;
  earned: number;
  spent: number;
  net: number;
}

export interface UserFlowSummary {
  userId: string;
  totalEarned: number;
  totalSpent: number;
  netFlow: number;
  accounts: UserAccountFlow[];
}

export interface AccountTypeSummary {
  accountType: string;
  totalBalance: number;
  totalEarned: number;
  totalSpent: number;
  transactionCount: number;
}

/**
 * Resolve the "year to date" window start anchored to budget periods.
 *
 * Returns the earliest start_date among budget periods that straddle 1 Jan of the
 * current year (start <= 1 Jan <= end), so the YTD window aligns to the budget
 * boundary instead of the calendar 1 Jan. Returns null when no period straddles it.
 */
export function resolveYtdBudgetStart(
  periods: BudgetPeriod[],
  now: Date = new Date()
): Date | null {
  const yearStartMs = financialDateTime(now).startOf('year').toMillis();
  let earliest: number | null = null;

  for (const period of periods) {
    const start = toDateTime(period.start_date)?.toJSDate().getTime();
    const end = (period.end_date ? toDateTime(period.end_date) : toDateTime(now))
      ?.toJSDate()
      .getTime();
    if (start == null || end == null) continue;
    if (start <= yearStartMs && end >= yearStartMs) {
      if (earliest == null || start < earliest) earliest = start;
    }
  }

  return earliest != null ? new Date(earliest) : null;
}

/**
 * Get processed budget periods for a user including synthetic active one
 */
export async function getProcessedUserPeriodsUseCase(user: User): Promise<BudgetPeriod[]> {
  const userPeriods = await BudgetPeriodsRepository.findByUser(user.id);

  const hasActive = userPeriods.some((p) => p.is_active && !p.end_date);

  if (!hasActive) {
    addSyntheticActivePeriod(user, userPeriods);
  }

  return userPeriods;
}

/**
 * Users, accounts, categories, budgets, and periods — no transactions.
 * Resolve reporting windows from this context before fetching txs.
 */
async function getReportsUsersAndPeriodsUseCase(
  groupId: string,
  groupUserIds?: string[],
  includePeriods = true
) {
  if (!groupId) throw new Error('Reports: groupId is required');
  const users = await UsersRepository.findByGroupId(groupId);

  const filteredUsers =
    groupUserIds && groupUserIds.length > 0
      ? users.filter((u) => groupUserIds.includes(u.id))
      : users;

  if (!includePeriods) return { users: filteredUsers, periods: [] };

  const storedPeriods = await BudgetPeriodsRepository.findByUserIds(filteredUsers.map((u) => u.id));
  const periodsByUser = new Map<string, BudgetPeriod[]>();
  for (const period of storedPeriods) {
    const list = periodsByUser.get(period.user_id) ?? [];
    list.push(period);
    periodsByUser.set(period.user_id, list);
  }
  const allPeriods = filteredUsers.flatMap((user) => {
    const periods = periodsByUser.get(user.id) ?? [];
    if (!periods.some((period) => period.is_active && !period.end_date)) {
      addSyntheticActivePeriod(user, periods);
    }
    return periods;
  });

  return {
    periods: allPeriods,
    users: filteredUsers,
  };
}

async function getNormalizedReportsAccountsUseCase(groupId: string): Promise<Account[]> {
  const allAccounts = await AccountsRepository.findByGroup(groupId);
  return (allAccounts || []).map((account: Account) => ({
    ...account,
    balance: Number(account.balance),
  }));
}

/** Inputs consumed by the Reports overview. */
export async function getReportsPageContextUseCase(
  groupId: string,
  groupUserIds?: string[],
  includePeriods = true
) {
  const [{ periods, users }, accounts, categories] = await Promise.all([
    getReportsUsersAndPeriodsUseCase(groupId, groupUserIds, includePeriods),
    getNormalizedReportsAccountsUseCase(groupId),
    CategoriesRepository.findAvailable(groupId),
  ]);
  return { accounts, periods, categories: categories || [], users };
}

/** Inputs consumed by the on-demand budget-period summaries. */
export async function getReportsPeriodContextUseCase(
  groupId: string,
  groupUserIds?: string[],
  executor?: DbExecutor
) {
  const [{ periods }, accounts, budgets] = await Promise.all([
    getReportsUsersAndPeriodsUseCase(groupId, groupUserIds),
    getNormalizedReportsAccountsUseCase(groupId),
    executor ? getBudgetsByGroupUseCase(groupId, executor) : getBudgetsByGroupUseCase(groupId),
  ]);
  return { periods, accounts, budgets };
}

export async function getReportsTransactionsUseCase(
  groupId: string,
  window: { startDate: Date; endDate: Date }
): Promise<{ transactions: Transaction[]; hasMore: boolean }> {
  const transactions = await ReportContributionsRepository.overview({
    groupId,
    start: financialDateKey(window.startDate),
    end: financialDateKey(window.endDate),
  });
  return { transactions, hasMore: false };
}

export async function getReportWindowInputs(
  groupId: string,
  windows: [DateWindow, (DateWindow | undefined)?, (DateWindow | undefined)?],
  accounts: Account[],
  memberId?: string
): Promise<Transaction[][]> {
  const toRange = ({ start, end }: DateWindow) => ({
    start: financialDateKey(start),
    end: financialDateKey(end),
  });
  const [current, previous, matched] = windows;
  const rows = await ReportContributionsRepository.overviewWindows(
    groupId,
    [
      toRange(current),
      previous ? toRange(previous) : undefined,
      matched ? toRange(matched) : undefined,
    ],
    memberId === undefined
      ? undefined
      : {
          memberId,
          exclusiveAccountIds: accounts
            .filter((a) => a.user_ids.length === 1 && a.user_ids[0] === memberId)
            .map((a) => a.id),
        }
  );
  const buckets: Transaction[][] = windows.map(() => []);
  for (const { window, ...row } of rows) buckets[window]!.push(row);
  return buckets;
}

/** Budget totals cover entire overlapping periods, independently of report filters and list limits. */
export async function getReportsPeriodSummariesUseCase(
  groupId: string,
  periods: BudgetPeriod[],
  accounts: Account[],
  budgets: Budget[],
  reportWindow: DateWindow
): Promise<ReportPeriodSummary[]> {
  const now = new Date();
  const relevant = periods
    .map((period) => ({ period, dates: parsePeriodDates(period, now) }))
    .filter(
      ({ dates: [start, end] }) =>
        end.toMillis() >= reportWindow.start.getTime() &&
        start.toMillis() <= reportWindow.end.getTime()
    );
  if (!relevant.length) return [];

  const ledger: Transaction[] = [];
  for (const [start, end] of mergePeriodWindows(relevant.map(({ dates }) => dates))) {
    const rows = await TransactionsRepository.aggregateByGroup(groupId, {
      startDate: start.toJSDate(),
      endDate: end.toJSDate(),
    });
    ledger.push(...rows);
  }
  return calculatePeriodSummariesUseCase(
    relevant.map(({ period }) => period),
    ledger,
    accounts,
    budgets
  );
}

/** Leftover vs allocation: sum of period envelope spent (same as the cards). */
export function calculatePeriodSummariesUseCase(
  periods: BudgetPeriod[],
  transactions: Transaction[],
  accounts: Account[],
  budgets: Budget[] = []
): ReportPeriodSummary[] {
  const now = new Date();
  const liveByUser = liveBudgetsByUserId(budgets);
  const summaries: ReportPeriodSummary[] = [];
  // Parse each ledger date once. Binary bounds avoid rescanning all historical rows
  // for every period; overlapping periods still receive their complete ledger.
  const dated = transactions
    .flatMap((tx) => {
      const time = toDateTime(tx.date)?.toMillis();
      return time != null && Number.isFinite(time) ? [{ tx, time }] : [];
    })
    .sort((a, b) => a.time - b.time);
  const bound = (time: number, inclusive: boolean) => {
    let low = 0;
    let high = dated.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (dated[mid]!.time < time || (inclusive && dated[mid]!.time === time)) low = mid + 1;
      else high = mid;
    }
    return low;
  };

  for (const period of periods) {
    const [start, end] = parsePeriodDates(period, now);
    const periodBudgets = resolvePeriodBudgets(period, liveByUser.get(period.user_id) ?? []);
    const totals = calculateEnvelopePeriodTotals(
      periodBudgets,
      dated
        .slice(
          bound(start.startOf('day').toMillis(), false),
          bound(end.endOf('day').toMillis(), true)
        )
        .map((row) => row.tx),
      start,
      end,
      accounts,
      period.user_id
    );
    summaries.push({
      id: period.id,
      name: `${formatDateShort(period.start_date)} - ${period.end_date ? formatDateShort(period.end_date) : 'Present'}`,
      startDate: toDateString(period.start_date),
      endDate: toDateString(period.end_date ?? now),
      spendableSpent: totals.spent,
      allocated: totals.allocated,
      remaining: totals.remaining,
      userId: period.user_id,
      isOpen: period.end_date == null,
    });
  }

  summaries.sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
  return summaries;
}
