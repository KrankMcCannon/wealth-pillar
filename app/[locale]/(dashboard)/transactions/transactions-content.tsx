'use client';

import { use } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import UserSelector from '@/components/shared/user-selector';
import type { User } from '@/lib/types';
import { stitchHome } from '@/styles/home-design-foundation';
import { useTransactionsContent, type UseTransactionsContentProps } from '@/features/transactions';
import { TransactionsLedger } from '@/features/transactions/components/transactions-ledger';
import type { TransactionsListData } from '@/server/use-cases/pages/transactions-page.use-case';
import { isAdmin } from '@/lib/utils/permissions';
import { importLedgerHref } from '@/features/transactions/utils/import-ledger-return';
import { hasLedgerFiltersToReset } from '@/features/transactions/components/filters/ledger-origin';

export default function TransactionsContent({
  showMemberTransfers = false,
  pageDataPromise,
  currentUser,
  groupUsers,
}: Readonly<{
  showMemberTransfers?: boolean;
  pageDataPromise: Promise<TransactionsListData>;
  currentUser: Pick<User, 'role'>;
  groupUsers: Pick<User, 'id' | 'name'>[];
}>) {
  const pageData = use(pageDataPromise);
  const searchParams = useSearchParams();
  const {
    transactions = [],
    hasMore: initialHasMore = false,
    nextCursor: initialNextCursor,
    appliedQuery,
    budgets = [],
    accounts = [],
    categories = [],
  } = pageData;

  const props: UseTransactionsContentProps = {
    transactions,
    hasMore: initialHasMore,
    budgets,
    accounts,
    appliedQuery,
    ...(initialNextCursor ? { nextCursor: initialNextCursor } : {}),
  };

  const t = useTranslations('TransactionsContent');

  const transfers = useTranslations('MemberTransfers');

  const {
    selectedUserId,
    handleUserFilterChange,
    filters,
    setFilters,
    selectedBudget,
    handleClearBudgetFilter,
    hasMore,
    isLoadingMore,
    loadMoreFailed,
    loadMore,
    listItems,
    accountNames,
    accountOrigin,
    handleEditTransaction,
    openModal,
    isNavigatingFilters,
    handleClearFilters,
    applyAdvancedFilters,
  } = useTransactionsContent(props);

  const hasResettableFilters = hasLedgerFiltersToReset(filters, accountOrigin);
  const selectedMemberName = groupUsers
    .find((member) => member.id === selectedUserId)
    ?.name?.trim();
  const perspectiveLabel =
    groupUsers.length > 1 && isAdmin(currentUser)
      ? selectedMemberName || t('Ledger.allPeople')
      : undefined;

  return (
    <>
      {groupUsers.length > 1 && (
        <div className="mx-auto w-full max-w-5xl min-w-0 px-4 pt-2">
          <UserSelector
            hideTitle
            currentUser={currentUser}
            users={groupUsers}
            value={selectedUserId ?? 'all'}
            onChange={handleUserFilterChange}
          />
        </div>
      )}
      {showMemberTransfers && (
        <div className="mx-auto w-full max-w-5xl px-4">
          <Link href="/transactions/people" prefetch={false} className={stitchHome.viewAllLink}>
            {transfers('title')}
          </Link>
        </div>
      )}
      <TransactionsLedger
        {...{
          accounts,
          transactions: listItems,
          accountNames,
          categories,
          filters,
          setFilters,
          onApplyAdvancedFilters: applyAdvancedFilters,
          hasMore,
          isLoadingMore,
          loadMoreFailed,
          isNavigatingFilters,
          onLoadMore: loadMore,
          onEditTransaction: handleEditTransaction,
          onAddTransaction: () => openModal('transaction'),
          importHref: importLedgerHref(searchParams.toString()),
          ...(hasResettableFilters ? { onClearFilters: handleClearFilters } : {}),
          emptyTitle: t('empty.title'),
          emptyDescription: hasResettableFilters
            ? t('empty.noFilterResults')
            : accountOrigin
              ? t('empty.forAccount', { name: accountOrigin.name })
              : selectedUserId
                ? t('empty.forUser')
                : t('empty.noTransactionsYet'),
          selectedUserId,
          accountOrigin,
          perspectiveLabel,
          ...(selectedBudget?.description !== undefined
            ? { budgetName: selectedBudget.description }
            : {}),
          ...(selectedBudget ? { onClearBudgetFilter: handleClearBudgetFilter } : {}),
        }}
      />
    </>
  );
}
