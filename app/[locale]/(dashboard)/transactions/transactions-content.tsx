'use client';

import { use } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import UserSelector from '@/components/shared/user-selector';
import type { User } from '@/lib/types';
import { stitchHome } from '@/styles/home-design-foundation';
import { useTransactionsContent, type UseTransactionsContentProps } from '@/features/transactions';
import { TransactionsLedger } from '@/features/transactions/components/transactions-ledger';
import type { TransactionsListData } from '@/server/use-cases/pages/transactions-page.use-case';
import { hasActiveFilters as hasActiveLedgerFilters } from '@/features/transactions/components/filters/filter-helpers';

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
    handleEditTransaction,
    openModal,
    isNavigatingFilters,
    handleClearFilters,
    applyAdvancedFilters,
  } = useTransactionsContent(props);

  const hasActiveFilters = hasActiveLedgerFilters(filters);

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
          onImportTransactions: () => openModal('import'),
          ...(hasActiveFilters ? { onClearFilters: handleClearFilters } : {}),
          emptyTitle: t('empty.title'),
          emptyDescription: hasActiveFilters
            ? t('empty.noFilterResults')
            : selectedUserId
              ? t('empty.forUser')
              : t('empty.noTransactionsYet'),
          selectedUserId,
          ...(selectedBudget?.description !== undefined
            ? { budgetName: selectedBudget.description }
            : {}),
          ...(selectedBudget ? { onClearBudgetFilter: handleClearBudgetFilter } : {}),
        }}
      />
    </>
  );
}
