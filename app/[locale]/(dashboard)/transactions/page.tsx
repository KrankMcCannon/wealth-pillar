/**
 * Transactions Page - Server Component
 *
 * Only the route-selected ledger is loaded; recorded rows use keyset pagination.
 */

import { memberTransfersEnabled } from '@/server/use-cases/transactions/member-transfers';
import { resolvePageContext } from '@/lib/auth/page-auth';
import { getTransactionsListData } from '@/server/use-cases/pages/transactions-page.use-case';
import { isAdmin } from '@/lib/utils/permissions';
import { Suspense } from 'react';
import { getRecurringLedgerData } from '@/server/use-cases/pages/recurring-ledger-page.use-case';
import {
  selectTransactionsPane,
  resolveTransactionsTab,
} from '@/features/transactions/utils/transactions-tab';
import { TransactionsWorkspace } from '@/features/transactions/components/transactions-workspace';
import { RecurringLedgerFallback } from '@/features/transactions/components/recurring-ledger';
import { PageLoader } from '@/components/shared/page-loader';
import { RecurringContent } from './recurring-content';
import {
  parseTransactionsListType,
  type TransactionsListQuery,
} from '@/server/use-cases/pages/transactions-page.use-case';
import TransactionsContent from './transactions-content';

async function TransactionsPageData({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const [{ currentUser, groupUsers, groupId }, resolvedSearchParams] = await Promise.all([
    resolvePageContext(params),
    searchParams,
  ]);

  const typeRaw =
    typeof resolvedSearchParams.type === 'string' ? resolvedSearchParams.type : undefined;
  const typeParam = parseTransactionsListType(typeRaw);
  const dateRangeRaw =
    typeof resolvedSearchParams.dateRange === 'string' ? resolvedSearchParams.dateRange : undefined;
  const dateRangeParam: TransactionsListQuery['dateRange'] =
    dateRangeRaw === 'all' ||
    dateRangeRaw === 'today' ||
    dateRangeRaw === 'week' ||
    dateRangeRaw === 'month' ||
    dateRangeRaw === 'year' ||
    dateRangeRaw === 'custom'
      ? dateRangeRaw
      : undefined;

  const query: TransactionsListQuery = {
    ...(typeof resolvedSearchParams.user === 'string' ? { user: resolvedSearchParams.user } : {}),
    ...(typeof resolvedSearchParams.q === 'string' ? { q: resolvedSearchParams.q } : {}),
    ...(typeParam ? { type: typeParam } : {}),
    ...(dateRangeParam ? { dateRange: dateRangeParam } : {}),
    ...(typeof resolvedSearchParams.startDate === 'string'
      ? { startDate: resolvedSearchParams.startDate }
      : {}),
    ...(typeof resolvedSearchParams.endDate === 'string'
      ? { endDate: resolvedSearchParams.endDate }
      : {}),
    ...(typeof resolvedSearchParams.account === 'string'
      ? { account: resolvedSearchParams.account }
      : {}),
    ...(typeof resolvedSearchParams.category === 'string'
      ? { category: resolvedSearchParams.category }
      : {}),
    ...(typeof resolvedSearchParams.categories === 'string'
      ? { categories: resolvedSearchParams.categories }
      : {}),
    ...(typeof resolvedSearchParams.budget === 'string'
      ? { budget: resolvedSearchParams.budget }
      : {}),
    ...(resolvedSearchParams.reserve === '1' ? { reserve: true } : {}),
  };

  const tab = resolveTransactionsTab(resolvedSearchParams.tab);
  const admin = isAdmin(currentUser);
  const { user: requestedUser, ...ledgerQuery } = query;
  const selectedUserId = admin
    ? groupUsers.find((user) => user.id === requestedUser)?.id
    : currentUser.id;

  const picker = {
    currentUser: { role: currentUser.role },
    groupUsers: groupUsers.map(({ id, name }) => ({ id, name })),
  };
  const panel = selectTransactionsPane(tab, {
    Transactions: () => (
      <Suspense key="recorded" fallback={<PageLoader variant="transactions" />}>
        <TransactionsContent
          {...picker}
          showMemberTransfers={memberTransfersEnabled()}
          pageDataPromise={getTransactionsListData(
            groupId,
            { ...ledgerQuery, ...(admin && selectedUserId ? { user: selectedUserId } : {}) },
            currentUser
          )}
        />
      </Suspense>
    ),
    Recurrent: () => (
      <Suspense key="recurring" fallback={<RecurringLedgerFallback />}>
        <RecurringContent
          {...picker}
          selectedUserId={selectedUserId}
          data={getRecurringLedgerData(
            groupId,
            admin ? (selectedUserId ? { selectedUserId } : {}) : { memberId: currentUser.id }
          ).catch(() => null)}
        />
      </Suspense>
    ),
  });

  return <TransactionsWorkspace tab={tab}>{panel}</TransactionsWorkspace>;
}

export default function TransactionsPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return <TransactionsPageData params={params} searchParams={searchParams} />;
}
