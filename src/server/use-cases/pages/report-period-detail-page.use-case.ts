import type { PeriodDetailView } from '@/features/reports/utils/period-detail-navigation';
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
import { isSyntheticBudgetPeriodId } from '../budget-periods/synthetic-active-period.logic';
import { calculatePeriodBudgetRollup } from '../budgets/budget.logic';
import { getBudgetsByUserUseCase } from '../budgets/get-budgets.use-case';
import type { ReportCategoryMetadata } from '../reports/report.logic';
import type { ReportPeriodSummary } from '../reports/reports.use-cases';
import {
  budgetCycleWindow,
  compareEnvelopeCycles,
  isPreviousCycle,
  readFrozenBudgetSnapshot,
  type BudgetCycleComparison,
  type SavedEnvelope,
} from '../budget-periods/frozen-budget-snapshot';
import { financialDateKey } from '@/lib/utils/financial-date';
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
  hasVerifiableEnvelopes: boolean;
  liveContributions: BudgetContributionPage | null;
  selectedCategory: string | null;
  isContinuation: boolean;
  liveAmounts: PeriodLiquidityAmounts;
  snapshotMatchesLive: boolean;
  isLatestClosed: boolean;
  canRewind: boolean;
  previousPeriodId: string | null;
  categoryRows: Array<ReportCategoryMetadata & { total: number }>;
  periodBudgets: Budget[];
  budgetProgress: BudgetProgress[];
  frozenEnvelopes?: SavedEnvelope[] | null;
  cycleComparisons?: Array<{ id: string; name: string; comparison: BudgetCycleComparison }>;
  snapshotRecordedAt?: string | null;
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
): ReportPeriodDetailPageData['categoryRows'] {
  const byKey = new Map(categories.map((category) => [category.key, category]));
  return Object.entries(spending)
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
  selection: {
    view?: PeriodDetailView;
    category?: string | undefined;
    cursor?: string | undefined;
  } = {}
): Promise<ReportPeriodDetailPageData> {
  const scope = AccessScope.for(currentUser);
  const overview = selection.view === undefined || selection.view === 'overview';
  const compareCycles = selection.view === undefined || selection.view === 'comparison';
  const activity = selection.view === undefined || selection.view === 'activity';
  const showFrozenEnvelopes = selection.view === undefined || selection.view === 'snapshot';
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
      period.end_date == null
        ? getBudgetsByUserUseCase(period.user_id, executor)
        : Promise.resolve([]),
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
    const previousRows =
      compareCycles || (overview && !period.end_date)
        ? await BudgetPeriodsRepository.findPredecessors(
            period.user_id,
            groupId,
            periodStart.toISODate()!,
            period.id,
            executor
          )
        : [];
    const [previous, second] = previousRows;
    const active = period.is_active
      ? period
      : overview
        ? await BudgetPeriodsRepository.findActiveByUser(period.user_id, executor)
        : null;
    const saved = readFrozenBudgetSnapshot(period, groupId);
    const priorSaved = previous ? readFrozenBudgetSnapshot(previous, groupId) : null;
    const previousWindow = previous ? budgetCycleWindow(previous) : null;
    const previousUnambiguous =
      previousWindow &&
      (!second || financialDateKey(second.start_date) !== previousWindow.start) &&
      previousWindow.end < periodStart.toISODate()!;
    const cycleComparisons =
      compareCycles && saved.kind === 'saved'
        ? saved.rows.map(
            (
              row
            ): {
              id: string;
              name: string;
              comparison: BudgetCycleComparison;
            } => {
              const current = { id: row.id, name: row.name };
              if (!priorSaved) return { ...current, comparison: { kind: 'noPrevious' } };
              if (!previousUnambiguous) return { ...current, comparison: { kind: 'unverified' } };
              if (priorSaved.kind !== 'saved')
                return { ...current, comparison: { kind: priorSaved.kind } };
              if (!isPreviousCycle(saved.window, priorSaved.window))
                return { ...current, comparison: { kind: 'unverified' } };
              const prior = priorSaved.rows.find(({ id }) => id === row.id);
              if (!prior) return { ...current, comparison: { kind: 'differentEnvelope' } };
              return {
                ...current,
                comparison: {
                  kind: 'compared',
                  data: compareEnvelopeCycles(saved.window, priorSaved.window, row, prior),
                },
              };
            }
          )
        : [];
    return {
      period,
      active,
      previous,
      previousUnambiguous,
      saved,
      cycleComparisons,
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
    summary,
    liveAmounts,
    storedAmounts,
    rollup,
    periodBudgets,
    liveContributions,
    active,
    previous,
    previousUnambiguous,
    saved,
    cycleComparisons,
  } = data;
  const categories =
    activity || (overview && period.end_date != null) ? await getAllCategoriesDeduped(groupId) : [];
  const isOpen = period.end_date == null;
  const isLatestClosed =
    !isOpen &&
    active?.group_id === groupId &&
    findLatestClosedPeriod([period], active)?.id === period.id;
  const canRewind = Boolean(
    isOpen &&
    period.is_active &&
    previousUnambiguous &&
    previous &&
    !previous.is_active &&
    previous.end_date
  );

  return {
    periodId: period.id,
    userId: period.user_id,
    summary,
    startDate: summary.startDate,
    endDate: summary.endDate,
    storedAmounts:
      selection.view === undefined
        ? storedAmounts
        : { spendableSpent: storedAmounts.spendableSpent, categorySpending: {} },
    liveAmounts: activity
      ? liveAmounts
      : { spendableSpent: liveAmounts.spendableSpent, categorySpending: {} },
    hasSavedSnapshot: periodHasFrozenSnapshot(period),
    snapshotMatchesLive:
      !periodHasFrozenSnapshot(period) || periodAmountsMatch(storedAmounts, liveAmounts),
    liveContributions,
    selectedCategory: selection.category ?? null,
    isContinuation: Boolean(selection.cursor),
    isLatestClosed,
    canRewind,
    previousPeriodId: canRewind ? previous!.id : null,
    categoryRows: activity ? categoryRowsFromSpending(rollup.categorySpending, categories) : [],
    periodBudgets: overview ? periodBudgets : [],
    budgetProgress: overview ? rollup.budgetProgress : [],
    hasVerifiableEnvelopes: saved.kind === 'saved',
    frozenEnvelopes: showFrozenEnvelopes && saved.kind === 'saved' ? saved.rows : null,
    cycleComparisons,
    snapshotRecordedAt:
      periodHasFrozenSnapshot(period) && period.snapshot_at
        ? new Date(period.snapshot_at).toISOString()
        : null,
    categories,
  };
}
