import { CACHE_TAGS } from '@/lib/cache/config';
import { AccessScope } from '@/lib/permissions/access-scope';
import { buildRecurringView, type DecoratedRecurringSeries } from '@/lib/recurring/recurring-view';
import type { Account, BudgetPeriod, Transaction, User } from '@/lib/types';
import { financialDateKey, financialDateTime } from '@/lib/utils/financial-date';
import { withDatabaseOperation } from '@/server/db/telemetry';
import { RecentActivityRepository } from '@/server/repositories/recent-activity.repository';
import {
  getAccountsByGroupDeduped,
  getGroupUsersByGroupIdDeduped,
} from '@/server/request-cache/services';
import { cacheLife, cacheTag } from 'next/cache';
import { computeDashboardBalanceViewModel } from '../accounts/account.logic';
import { getActiveBudgetPeriodsForUsersUseCase } from '../budget-periods/get-active-budget-periods-for-users.use-case';
import { buildBudgetsByUserPure } from '../budgets/budget.logic';
import { isOpenBudgetCycle } from '../shared/period.logic';
import { getBudgetsByGroupUseCase } from '../budgets/get-budgets.use-case';
import { getBudgetPeriodTransactionsUseCase } from '../budgets/get-budget-period-transactions.use-case';
import { getSeriesByGroupUseCase } from '../recurring/recurring.use-cases';
import { buildHomeBudgetBriefing } from './home-budget-briefing';

export interface HomeByScope<T> {
  all: T;
  byUserId: Record<string, T>;
}

export type RecentActivityByScope = HomeByScope<Transaction[]>;

/** Authenticate at the page boundary. Only authorized, independently resolving slices cross RSC. */
export function getDashboardSections(groupId: string, viewer: User) {
  if (!groupId || viewer.group_id !== groupId) throw new Error('NOT_FOUND');
  const scope = AccessScope.for(viewer);
  const now = financialDateTime(new Date());
  // Shares the account read between slices, but neither a ledger scan nor a
  // group-user lookup is an input to the critical balance for a member.
  const accounts = withDatabaseOperation('dashboard', () => getAccountsByGroupDeduped(groupId));
  const users = scope.isAdmin
    ? withDatabaseOperation('dashboard', () => getGroupUsersByGroupIdDeduped(groupId))
    : Promise.resolve([viewer]);

  return {
    users,
    balances: accounts.then((all) => computeHomeBalances(scope, all)),
    budgets: users.then((visibleUsers) =>
      withDatabaseOperation('dashboard', () => getCachedHomeBudgets(groupId, visibleUsers))
    ),
    upcoming: Promise.all([
      users,
      withDatabaseOperation('dashboard', () => getSeriesByGroupUseCase(groupId)),
    ]).then(([visibleUsers, series]): HomeByScope<DecoratedRecurringSeries[]> => {
      const decorated = buildRecurringView(scope.filterShared(series), {
        reference: now,
      }).upcomingSeries;
      return {
        all: scope.isAdmin ? decorated.slice(0, 3) : [],
        byUserId: Object.fromEntries(
          visibleUsers.map(({ id }) => [
            id,
            decorated.filter((item) => item.user_ids.includes(id)).slice(0, 3),
          ])
        ),
      };
    }),
    recent: Promise.all([users, accounts]).then(([visibleUsers, allAccounts]) =>
      withDatabaseOperation('dashboard', () =>
        getCachedHomeRecent(
          groupId,
          visibleUsers.map((user) => user.id),
          allAccounts,
          scope.isAdmin,
          financialDateKey(now)
        )
      )
    ),
  };
}

function computeHomeBalances(scope: AccessScope, allAccounts: Account[]) {
  const accounts = scope.filterShared(allAccounts);
  const accountBalances = Object.fromEntries(
    accounts.map((account) => {
      const balance = Number(account.balance);
      if (account.balance == null || !Number.isFinite(balance))
        throw new Error('Invalid account balance');
      return [account.id, balance];
    })
  );
  const userIds = scope.isAdmin
    ? [...new Set(accounts.flatMap((account) => account.user_ids))]
    : [scope.viewerId];
  return {
    ...computeDashboardBalanceViewModel(accounts, accountBalances, userIds),
    accountBalances,
  };
}

async function getCachedHomeBudgets(groupId: string, visibleUsers: User[]) {
  'use cache';
  cacheLife('minutes');
  cacheTag(
    `group:${groupId}:transactions`,
    `group:${groupId}:accounts`,
    `group:${groupId}:budgets`
  );
  cacheTag(CACHE_TAGS.BUDGET_PERIODS, CACHE_TAGS.GROUP_USERS(groupId));
  for (const { id } of visibleUsers) cacheTag(CACHE_TAGS.USER_BUDGET_PERIODS(id));

  const userIds = visibleUsers.map(({ id }) => id);
  const [budgets, periods] = await Promise.all([
    getBudgetsByGroupUseCase(groupId),
    getActiveBudgetPeriodsForUsersUseCase(userIds),
  ]);
  const activeUsers = visibleUsers.filter(
    ({ id }) =>
      isOpenBudgetCycle(periods[id]) &&
      budgets.some((budget) => budget.user_id === id && budget.amount > 0)
  );
  const budgetPeriods: Record<string, BudgetPeriod | null> = Object.fromEntries(
    activeUsers.map(({ id }) => [id, periods[id] ?? null])
  );
  if (!activeUsers.length) return buildHomeBudgetBriefing({}, userIds);
  // Same exact budget math and complete ledger as Budget. Do not fetch chart or category metadata.
  const now = new Date();
  const [accounts, ledger] = await Promise.all([
    getAccountsByGroupDeduped(groupId),
    getBudgetPeriodTransactionsUseCase(
      groupId,
      activeUsers.map(({ id }) => id),
      budgetPeriods,
      now
    ),
  ]);
  return buildHomeBudgetBriefing(
    buildBudgetsByUserPure(activeUsers, budgets, ledger, budgetPeriods, now, accounts),
    userIds
  );
}

async function getCachedHomeRecent(
  groupId: string,
  userIds: string[],
  accounts: Account[],
  includeGroup: boolean,
  today: string
): Promise<RecentActivityByScope> {
  'use cache';
  cacheLife('minutes');
  cacheTag(
    `group:${groupId}:transactions`,
    `group:${groupId}:accounts`,
    CACHE_TAGS.GROUP_USERS(groupId)
  );
  return RecentActivityRepository.byGroupScopes(groupId, userIds, accounts, {
    includeGroup,
    today,
  });
}
