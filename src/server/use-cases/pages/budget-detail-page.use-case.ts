import { AccessScope } from '@/lib/permissions/access-scope';
import type { User } from '@/lib/types';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { BudgetsRepository } from '@/server/repositories/budgets.repository';
import { consistentFinancialRead } from '@/server/repositories/db-executor';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';
import { getAllCategoriesDeduped } from '@/server/request-cache/services';
import { accountsToMap } from '@/server/ledger';
import {
  hasContributionCursorShape,
  readContributionCursor,
} from '@/server/ledger/contribution-cursor';
import { notFound } from 'next/navigation';
import {
  readBudgetContributionPage,
  summarizeBudgetContributions,
} from '../budgets/budget-contributions.logic';
import { calculateBudgetProgress } from '../budgets/budget.logic';
import { getCategoryColor, getCategoryLabel } from '../categories/category.logic';
import {
  readActiveEnvelopeComparison,
  type BudgetCycleComparison,
} from '../budget-periods/frozen-budget-snapshot';
import { isOpenBudgetCycle, parsePeriodDates } from '../shared/period.logic';
import type { BudgetDetailPageData } from './budget-detail-page.types';

export type { BudgetDetailPageData } from './budget-detail-page.types';

export async function getBudgetDetailPageData(
  groupId: string,
  budgetId: string,
  currentUser: User,
  selection: { category?: string | undefined; cursor?: string | undefined } = {}
): Promise<BudgetDetailPageData> {
  if (currentUser.group_id !== groupId) notFound();
  const scope = AccessScope.for(currentUser);
  if (selection.cursor && !hasContributionCursorShape(selection.cursor)) notFound();

  const data = await consistentFinancialRead(async (executor) => {
    const saved = await BudgetsRepository.getById(
      budgetId,
      { groupId, ...(scope.isAdmin ? {} : { userId: scope.viewerId }) },
      executor
    );
    if (!saved || saved.group_id !== groupId || !scope.canViewOwned(saved)) notFound();
    if (selection.category !== undefined && !saved.categories.includes(selection.category))
      notFound();

    const budget = { ...saved, amount: Number(saved.amount) };
    const activePeriod = await BudgetPeriodsRepository.findActiveByUser(budget.user_id, executor);
    if (
      !isOpenBudgetCycle(activePeriod) ||
      (activePeriod.group_id && activePeriod.group_id !== groupId)
    )
      notFound();
    const accounts = await AccountsRepository.findByGroup(groupId, executor);
    const [periodStart, periodEnd] = parsePeriodDates(activePeriod);
    const cursorScope = [
      'budget',
      groupId,
      scope.viewerId,
      saved.id,
      activePeriod.id,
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
    const accountMap = accountsToMap(accounts);
    const entries = budget.categories.length
      ? await TransactionsRepository.aggregateByGroup(
          groupId,
          { ...dateWindow, categoryKeys: budget.categories },
          executor
        )
      : [];
    const metrics = summarizeBudgetContributions(entries, accountMap, budget.user_id);
    const base = calculateBudgetProgress(budget, [], accounts, budget.user_id, periodStart);
    const spent = Math.max(0, metrics.net);
    const progress = {
      ...base,
      spent,
      remaining: base.amount - spent,
      percentage: base.amount > 0 ? (spent / base.amount) * 100 : 0,
      transactionCount: metrics.count,
    };
    const cycleComparison: BudgetCycleComparison =
      activePeriod?.is_active && activePeriod.end_date == null && activePeriod.group_id === groupId
        ? readActiveEnvelopeComparison(
            budget,
            spent,
            {
              id: activePeriod.id,
              start: periodStart.toISODate()!,
              end: periodEnd.toISODate()!,
            },
            await BudgetPeriodsRepository.findPredecessors(
              budget.user_id,
              groupId,
              periodStart.toISODate()!,
              activePeriod.id,
              executor
            )
          )
        : { kind: 'noActive' };
    const page = await readBudgetContributionPage({
      groupId,
      ownerId: budget.user_id,
      categoryKeys: selection.category === undefined ? budget.categories : [selection.category],
      ...dateWindow,
      accounts: accountMap,
      allowOwnedRowEdit: true,
      cursor,
      cursorScope,
      executor,
    });
    return {
      budget,
      progress,
      activePeriod,
      periodStart: periodStart.toISO(),
      periodEnd: periodEnd.toISO(),
      metrics,
      page,
      cycleComparison,
    };
  });

  // Label lookup does not influence which rows contributed or their amounts.
  const availableCategories = await getAllCategoriesDeduped(groupId);
  const categoryKeys = new Set(data.budget.categories);
  const categories = availableCategories.filter(
    (c) => categoryKeys.has(c.key) || categoryKeys.has(c.id)
  );
  const categoryBreakdown = Array.from(data.metrics.byCategory, ([key, metrics]) => ({
    key,
    label: getCategoryLabel(categories, key),
    color: getCategoryColor(categories, key),
    ...metrics,
  })).sort((a, b) => b.spent - a.spent);

  return {
    cycleComparison: data.cycleComparison,
    transactionCount: data.metrics.count,
    budget: data.budget,
    progress: data.progress,
    activePeriod: data.activePeriod,
    periodStart: data.periodStart,
    periodEnd: data.periodEnd,
    categoryBreakdown,
    contributionRows: data.page.rows,
    contributionNet:
      selection.category === undefined
        ? data.metrics.net
        : (data.metrics.byCategory.get(selection.category)?.spent ?? 0),
    selectedCategory: selection.category ?? null,
    isContinuation: Boolean(selection.cursor),
    nextCursor: data.page.nextCursor,
    groupedTransactions: [],
    accounts: [],
    categories,
  };
}
