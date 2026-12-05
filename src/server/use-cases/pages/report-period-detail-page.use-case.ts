import { AccessScope } from '@/lib/permissions/access-scope';
import {
  hasContributionCursorShape,
  readContributionCursor,
} from '@/server/ledger/contribution-cursor';
import type { Budget, BudgetProgress, Category, PeriodLiquidityAmounts, User } from '@/lib/types';
import { formatDateShort, toDateString } from '@/lib/utils/date-utils';
import { roundMoney } from '@/lib/utils/money';
import { accountsToMap } from '@/server/ledger';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { consistentFinancialRead } from '@/server/repositories/db-executor';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { UsersRepository } from '@/server/repositories/users.repository';
import { getAllCategoriesDeduped } from '@/server/request-cache/services';
import { notFound } from 'next/navigation';
import { findLatestClosedPeriod } from '../budget-periods/edit-closing-date.use-case';
import {
  periodHasFrozenSnapshot,
  resolvePeriodAmounts,
} from '../budget-periods/period-amounts.logic';
import {
  categoryKeysFromBudgets,
  resolvePeriodBudgets,
} from '../budget-periods/period-budgets.logic';
import { findPreviousPeriod } from '../budget-periods/rewind-closed-period.use-case';
import { isSyntheticBudgetPeriodId } from '../budget-periods/synthetic-active-period.logic';
import { calculatePeriodBudgetRollup } from '../budgets/budget.logic';
import { getBudgetsByUserUseCase } from '../budgets/get-budgets.use-case';
import type { ReportsTopExpenseRow } from '../reports/report.logic';
import type { ReportPeriodSummary } from '../reports/reports.use-cases';
import { getProcessedUserPeriodsUseCase } from '../reports/reports.use-cases';
import { parsePeriodDates } from '../shared/period.logic';
import {
  readBudgetContributionPage,
  type BudgetContributionPage,
} from '../budgets/budget-contributions.logic';

export interface ReportPeriodDetailPageData {
  periodId: string;
  userId: string;
  summary: ReportPeriodSummary;
  startDate: string;
  endDate: string;
  storedAmounts: PeriodLiquidityAmounts;
  hasSavedSnapshot: boolean;
  liveContributions: BudgetContributionPage | null;
  selectedCategory: string | null;
  isContinuation: boolean;
  liveAmounts: PeriodLiquidityAmounts;
  snapshotMatchesLive: boolean;
  isLatestClosed: boolean;
  canRewind: boolean;
  previousPeriodId: string | null;
  categoryRows: ReportsTopExpenseRow[];
  periodBudgets: Budget[];
  budgetProgress: BudgetProgress[];
  categories: Category[];
  /** ponytail: category labels/colors come from the current catalog, not a historical snapshot. */
}

function periodAmountsMatch(a: PeriodLiquidityAmounts, b: PeriodLiquidityAmounts): boolean {
  if (a.spendableSpent !== b.spendableSpent) return false;
  const keys = new Set([...Object.keys(a.categorySpending), ...Object.keys(b.categorySpending)]);
  for (const key of keys) {
    if (roundMoney(a.categorySpending[key] ?? 0) !== roundMoney(b.categorySpending[key] ?? 0)) {
      return false;
    }
  }
  return true;
}

function categoryRowsFromSpending(
  spending: Record<string, number>,
  categories: Category[]
): ReportsTopExpenseRow[] {
  const byKey = new Map(categories.map((category) => [category.key, category]));
  return Object.entries(spending)
    .filter(([, total]) => total !== 0)
    .sort((a, b) => b[1] - a[1])
    .map(([key, total]) => {
      const category = byKey.get(key);
      return {
        id: category?.id ?? key,
        key,
        name: category?.label ?? key,
        total,
        color: category?.color ?? '',
      };
    });
}

export async function getReportPeriodDetailPageData(
  groupId: string,
  periodId: string,
  currentUser: User,
  selection: { category?: string | undefined; cursor?: string | undefined } = {}
): Promise<ReportPeriodDetailPageData> {
  const scope = AccessScope.for(currentUser);
  if (
    currentUser.group_id !== groupId ||
    (selection.cursor && (!hasContributionCursorShape(selection.cursor) || !selection.category))
  ) {
    notFound();
  }
  if (isSyntheticBudgetPeriodId(periodId)) {
    notFound();
  }

  const data = await consistentFinancialRead(async (executor) => {
    const period = await BudgetPeriodsRepository.findById(periodId, executor);
    if (!period || !scope.canViewUser(period.user_id)) {
      notFound();
    }
    if (period.group_id && period.group_id !== groupId) {
      notFound();
    }

    const ownerRow = await UsersRepository.findById(period.user_id, executor);
    if (!ownerRow || ownerRow.group_id !== groupId) {
      notFound();
    }
    const owner = ownerRow as unknown as User;
    const [accounts, budgets] = await Promise.all([
      AccountsRepository.findByGroup(groupId, executor),
      getBudgetsByUserUseCase(period.user_id, executor),
    ]);

    const periodBudgets = resolvePeriodBudgets(period, budgets);
    const envelopeKeys = categoryKeysFromBudgets(
      periodBudgets.filter((budget) => budget.amount > 0)
    );
    const [periodStart, periodEnd] = parsePeriodDates(period);
    if (selection.category !== undefined && !envelopeKeys.has(selection.category)) notFound();
    const cursorScope = [
      'period',
      groupId,
      scope.viewerId,
      period.id,
      periodStart.toISODate()!,
      periodEnd.toISODate()!,
      selection.category ?? '',
    ];
    const cursor = selection.cursor
      ? readContributionCursor(selection.cursor, cursorScope)
      : undefined;
    if (selection.cursor && !cursor) notFound();

    if (cursor && (cursor.date < periodStart.toISODate()! || cursor.date > periodEnd.toISODate()!))
      notFound();
    const dateWindow = { startDate: periodStart.toJSDate(), endDate: periodEnd.toJSDate() };
    const transactions = envelopeKeys.size
      ? await TransactionsRepository.aggregateByGroup(
          groupId,
          { ...dateWindow, categoryKeys: [...envelopeKeys] },
          executor
        )
      : [];
    const rollup = calculatePeriodBudgetRollup(
      periodBudgets,
      transactions,
      periodStart,
      periodEnd,
      accounts,
      period.user_id
    );
    const summary: ReportPeriodSummary = {
      id: period.id,
      name: `${formatDateShort(period.start_date)} - ${period.end_date ? formatDateShort(period.end_date) : 'Present'}`,
      startDate: toDateString(periodStart),
      endDate: toDateString(periodEnd),
      userId: period.user_id,
      isOpen: period.end_date == null,
      spendableSpent: rollup.spent,
      allocated: rollup.allocated,
      remaining: rollup.remaining,
    };

    const storedAmounts = resolvePeriodAmounts(
      period,
      transactions,
      accounts,
      undefined,
      envelopeKeys
    );
    const liveAmounts: PeriodLiquidityAmounts = {
      spendableSpent: rollup.spent,
      categorySpending: rollup.categorySpending,
    };

    const liveContributions =
      selection.category === undefined
        ? null
        : await readBudgetContributionPage({
            groupId,
            ownerId: owner.id,
            accounts: accountsToMap(accounts),
            categoryKeys: [selection.category],
            ...dateWindow,
            cursor,
            cursorScope,
            executor,
          });
    return {
      period,
      owner,
      summary,
      liveAmounts,
      storedAmounts,
      rollup,
      periodBudgets,
      liveContributions,
    };
  });

  // Presentation metadata does not change financial values from the read transaction.
  const {
    period,
    owner,
    summary,
    liveAmounts,
    storedAmounts,
    rollup,
    periodBudgets,
    liveContributions,
  } = data;
  const [categories, periods] = await Promise.all([
    getAllCategoriesDeduped(groupId),
    getProcessedUserPeriodsUseCase(owner),
  ]);
  const active = periods.find((row) => row.is_active) ?? null;
  const latestClosed = findLatestClosedPeriod(periods, active);
  const isOpen = period.end_date == null;
  const isLatestClosed = !isOpen && latestClosed?.id === period.id;
  const previous = findPreviousPeriod(periods, period);
  const canRewind = Boolean(
    isOpen && period.is_active && previous && !previous.is_active && previous.end_date
  );

  return {
    periodId: period.id,
    userId: period.user_id,
    summary,
    startDate: summary.startDate,
    endDate: summary.endDate,
    storedAmounts,
    liveAmounts,
    hasSavedSnapshot: periodHasFrozenSnapshot(period),
    snapshotMatchesLive:
      !periodHasFrozenSnapshot(period) || periodAmountsMatch(storedAmounts, liveAmounts),
    liveContributions,
    selectedCategory: selection.category ?? null,
    isContinuation: Boolean(selection.cursor),
    isLatestClosed,
    canRewind,
    previousPeriodId: canRewind ? previous!.id : null,
    categoryRows: categoryRowsFromSpending(rollup.categorySpending, categories),
    periodBudgets,
    budgetProgress: rollup.budgetProgress,
    categories,
  };
}
