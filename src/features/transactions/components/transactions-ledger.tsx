'use client';
import { useCurrency } from '@/providers/currency-provider';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CornerUpLeft, Search, SlidersHorizontal, Upload, X } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { HomeDashboardMain, PageFab } from '@/components/layout';
import { Button, Input, Spinner } from '@/components/ui';
import { FilterDrawer } from '@/components/ui/filters';
import { TransactionFilters } from '@/features/transactions';
import { TransactionRow } from './transaction-row';
import { groupByDay } from '@/features/transactions/utils/group-by-day';
import { currentSpendable, spendableByDay } from '@/features/transactions/utils/spendable';
import { pickVisibleLedgerDay } from '@/features/transactions/utils/visible-ledger-day';
import { getCategoryLabel } from '@/server/use-cases/categories/category.logic';
import { focusModalOpener } from '@/lib/navigation/focus-modal-opener';
import { useMounted } from '@/hooks/use-mounted';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';

import { cn } from '@/lib/utils';
import { stitchHome, stitchTransactions } from '@/styles/home-design-foundation';
import { transactionStyles } from '@/features/transactions/theme/transaction-styles';
import type { TransactionTypeFilter } from '@/server/use-cases/transactions/transaction.logic';
import { useAccounts } from '@/stores/reference-data-store';
import { CompactSegments, FilterDock } from './filter-dock';
import { StickyTotal } from './sticky-total';
import {
  getActiveFilterDescriptors,
  getActiveFilterLabel,
  hasActiveFilters,
} from './filters/filter-helpers';
import {
  hasLedgerFiltersToReset,
  resetLedgerFilters,
  resetLedgerAdvancedFilters,
} from './filters/ledger-origin';
import type { TransactionsLedgerProps } from './transactions-workspace-props';

export function TransactionsLedger(props: TransactionsLedgerProps) {
  const { format: formatCurrencyLocale } = useCurrency();
  const mounted = useMounted();

  const tLedger = useTranslations('TransactionsContent.Ledger');
  const tFilters = useTranslations('Transactions.Filters');
  const locale = useLocale();
  const money = (value: number) => formatCurrencyLocale(value, locale);
  const tChips = useTranslations('Transactions.Filters.FilterChips');
  const tLoadMore = useTranslations('Transactions.LoadMore');
  const tTable = useTranslations('Transactions.Table');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filtersDraft, setFiltersDraft] = useState(props.filters);
  const [rangeValid, setRangeValid] = useState(true);
  const [filterRevision, setFilterRevision] = useState(0);
  const storeAccounts = useAccounts();
  const accounts = storeAccounts.length > 0 ? storeAccounts : props.accounts;

  const showSpendable = !hasActiveFilters(props.filters);
  const trackDailySpendable = showSpendable && !props.selectedUserId;
  const filtersTrigger = useRef<HTMLButtonElement>(null);

  const dayGroups = useMemo(
    () => groupByDay(props.transactions, locale, props.filters.accountId),
    [props.transactions, locale, props.filters.accountId]
  );
  const spendableNow = useMemo(
    () =>
      showSpendable
        ? currentSpendable(accounts, {
            ...(props.selectedUserId ? { userId: props.selectedUserId } : {}),
            ...(props.filters.accountId && props.filters.accountId !== 'all'
              ? { accountId: props.filters.accountId }
              : {}),
          })
        : 0,
    [showSpendable, accounts, props.selectedUserId, props.filters.accountId]
  );
  const spendableAtDay = useMemo(
    () => (trackDailySpendable ? spendableByDay(dayGroups, spendableNow, accounts) : null),
    [trackDailySpendable, dayGroups, spendableNow, accounts]
  );

  const totalRef = useRef<HTMLDivElement>(null);
  const dayEls = useRef(new Map<string, HTMLElement>());
  const newestDay = dayGroups[0]?.isoDate;
  const [visibleDay, setVisibleDay] = useState({ newestDay, day: newestDay });
  const topDay = visibleDay.newestDay === newestDay ? visibleDay.day : newestDay;

  useLayoutEffect(() => {
    if (!trackDailySpendable) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = totalRef.current?.getBoundingClientRect().bottom ?? 160;
      const bottoms = new Map<string, number>();
      for (const group of dayGroups) {
        const el = dayEls.current.get(group.isoDate);
        if (!el) continue;
        bottoms.set(group.isoDate, el.getBoundingClientRect().bottom);
      }
      const nextDay = pickVisibleLedgerDay(dayGroups, bottoms, line, newestDay);
      setVisibleDay((current) =>
        current.newestDay === newestDay && current.day === nextDay
          ? current
          : { newestDay, day: nextDay }
      );
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [trackDailySpendable, dayGroups, newestDay]);

  // A member's list omits other members' movements on shared accounts, so it
  // cannot reconstruct those accounts' historical balances.
  const atNewestDay = Boolean(props.selectedUserId) || !topDay || topDay === newestDay;
  const total = atNewestDay ? spendableNow : (spendableAtDay?.get(topDay) ?? spendableNow);
  const asOfGroup = dayGroups.find((group) => group.isoDate === topDay);
  const caption = atNewestDay
    ? tLedger('canSpend')
    : asOfGroup
      ? tLedger('asOf', { date: asOfGroup.formattedDate })
      : tLedger('canSpend');

  const sentinelRef = useRef<HTMLDivElement>(null);
  useInfiniteScrollSentinel(sentinelRef, {
    enabled:
      props.hasMore &&
      props.transactions.length > 0 &&
      !props.isNavigatingFilters &&
      !props.loadMoreFailed,
    hasMore: props.hasMore,
    isLoading: props.isLoadingMore,
    onLoadMore: props.onLoadMore,
  });

  const activeFilterDescriptors = getActiveFilterDescriptors(props.filters, {
    accountNames: props.accountNames,
    categories: props.categories,
    budgetName: props.budgetName,
  });
  const accountOrigin = props.accountOrigin;
  const resettableDescriptors = accountOrigin
    ? activeFilterDescriptors.filter(({ key }) => key !== 'account')
    : activeFilterDescriptors;
  const hasResettableFilters = hasLedgerFiltersToReset(props.filters, accountOrigin);
  const advancedCount = resettableDescriptors.length;
  const restoreFilterFocus = () => filtersTrigger.current?.focus({ preventScroll: true });

  const resetDraftAdvancedFilters = () => {
    setFiltersDraft((draft) => resetLedgerAdvancedFilters(draft, accountOrigin));
    setFilterRevision((revision) => revision + 1);
    setRangeValid(true);
  };

  return (
    <>
      {showSpendable ? (
        <StickyTotal totalRef={totalRef}>
          <section aria-labelledby="spendable-total-label">
            <p
              id="spendable-total-label"
              className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              {caption}
            </p>
            <p
              className={cn(
                'mt-0.5 font-display text-[32px] font-semibold tabular-nums leading-none tracking-[-0.03em]',
                total >= 0 ? 'text-foreground' : stitchHome.amountExpense
              )}
              aria-live="polite"
            >
              {total < 0 ? '−' : ''}
              {money(Math.abs(total))}
            </p>
          </section>
        </StickyTotal>
      ) : null}

      <HomeDashboardMain
        id="main-transactions"
        className="mx-auto max-w-5xl gap-2.5 pb-[calc(11rem+env(safe-area-inset-bottom))] pt-1.5"
        ariaBusy={props.isNavigatingFilters}
      >
        {accountOrigin || props.perspectiveLabel ? (
          <section
            aria-label={tLedger('contextAria')}
            className="min-w-0 rounded-lg bg-muted/60 px-3 py-2 text-sm"
          >
            <p className="wrap-break-word text-muted-foreground">
              {accountOrigin ? tLedger('accountContext', { name: accountOrigin.name }) : null}
              {props.perspectiveLabel ? (
                <span className={accountOrigin ? 'block' : undefined}>
                  {tLedger('peopleContext', { name: props.perspectiveLabel })}
                </span>
              ) : null}
            </p>
            {accountOrigin ? (
              <div className="flex flex-wrap items-center gap-x-4">
                <Link
                  href={accountOrigin.href}
                  prefetch={false}
                  className={cn(stitchHome.viewAllLink, 'min-h-11 gap-1.5')}
                >
                  <CornerUpLeft className="size-4" aria-hidden />
                  {tLedger('backToAccount')}
                </Link>
                <button
                  type="button"
                  className={cn(stitchHome.viewAllLink, 'min-h-11')}
                  disabled={!mounted}
                  onClick={() => props.setFilters({ ...props.filters, accountId: 'all' })}
                >
                  {tLedger('showAllAccounts')}
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                disabled={!mounted}
                value={props.filters.searchQuery}
                onChange={(event) =>
                  props.setFilters({ ...props.filters, searchQuery: event.target.value })
                }
                placeholder={tFilters('searchPlaceholder')}
                aria-label={tFilters('searchPlaceholder')}
                className="min-h-11 rounded-xl border-border/30 bg-muted/70 pl-10 pr-10"
              />
              {props.filters.searchQuery ? (
                <button
                  type="button"
                  disabled={!mounted}
                  onClick={() => props.setFilters({ ...props.filters, searchQuery: '' })}
                  className="absolute right-0 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                  aria-label={tFilters('clearSearchAria')}
                >
                  <X className="size-4" aria-hidden />
                </button>
              ) : null}
            </div>
            <button
              ref={filtersTrigger}
              type="button"
              disabled={!mounted}
              onClick={(event) => {
                focusModalOpener(event.currentTarget);
                setFiltersDraft(props.filters);
                setRangeValid(true);
                setFiltersOpen(true);
              }}
              className={cn(
                'flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                advancedCount > 0
                  ? 'border border-transparent bg-accent text-foreground ring-1 ring-inset ring-primary/35'
                  : 'border border-border/35 bg-muted/80 text-muted-foreground hover:text-foreground'
              )}
              aria-haspopup="dialog"
              aria-expanded={filtersOpen}
              aria-label={
                advancedCount > 0
                  ? tChips('filtersActiveAria', { count: advancedCount })
                  : tChips('filters')
              }
            >
              <SlidersHorizontal className="size-4 shrink-0" aria-hidden />
              <span>{tChips('filters')}</span>
              {advancedCount > 0 ? (
                <span className="rounded-full bg-background px-1.5 tabular-nums" aria-hidden>
                  {advancedCount}
                </span>
              ) : null}
            </button>
          </div>
          <FilterDock>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <CompactSegments
                ariaLabel={tLedger('typesAria')}
                selected={props.filters.type}
                onSelect={(type: TransactionTypeFilter) =>
                  props.setFilters({ ...props.filters, type })
                }
                options={[
                  { key: 'all' as const, label: tFilters('typeOptions.all') },
                  { key: 'income' as const, label: tFilters('typeOptions.income') },
                  { key: 'expense' as const, label: tFilters('typeOptions.expense') },
                  { key: 'transfer' as const, label: tFilters('typeOptions.transfer') },
                ]}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!mounted}
                  onClick={(event) => {
                    focusModalOpener(event.currentTarget);
                    props.onImportTransactions();
                  }}
                  className={cn(stitchHome.viewAllLink, 'min-h-11 gap-1.5')}
                >
                  <Upload className="size-4" aria-hidden />
                  <span>{tChips('import')}</span>
                </button>
              </div>
            </div>
          </FilterDock>
          {hasResettableFilters ? (
            <section
              aria-label={tFilters('activeSummary')}
              className="flex flex-wrap items-center gap-2"
            >
              <p className="w-full text-xs font-medium text-muted-foreground">
                {tFilters('activeSummary')}
              </p>
              {resettableDescriptors.map((descriptor) => {
                const label = getActiveFilterLabel(descriptor, props.filters, tFilters, locale);
                return (
                  <Button
                    key={descriptor.key}
                    type="button"
                    variant="outline"
                    className="h-auto min-h-11 max-w-full gap-1.5 rounded-full px-3 py-2 text-sm"
                    disabled={!mounted}
                    aria-label={tFilters('clearFilterAria', { label })}
                    onClick={() => {
                      restoreFilterFocus();
                      props.setFilters(descriptor.nextFilters);
                    }}
                  >
                    <span className="min-w-0 wrap-break-word whitespace-normal text-left">
                      {label}
                    </span>
                    <X className="size-3.5 shrink-0" aria-hidden />
                  </Button>
                );
              })}
              <button
                type="button"
                disabled={!mounted}
                onClick={() => {
                  restoreFilterFocus();
                  if (props.onClearFilters) props.onClearFilters();
                  else props.setFilters(resetLedgerFilters(props.filters, accountOrigin));
                }}
                className={transactionStyles.filters.clearAll}
              >
                <X className={transactionStyles.filters.clearAllIcon} aria-hidden />
                <span>{tFilters(accountOrigin ? 'clearWithinAccount' : 'clearAll')}</span>
              </button>
            </section>
          ) : null}
        </div>

        {props.transactions.length === 0 && !props.isNavigatingFilters ? (
          <div className={cn(stitchTransactions.emptyState, 'mt-3')} role="status">
            <p className={stitchTransactions.emptyTitle}>{props.emptyTitle}</p>
            <p className={stitchTransactions.emptyDescription}>{props.emptyDescription}</p>
            <Button
              type="button"
              variant="outline"
              className="mt-3 min-h-11"
              disabled={!mounted}
              onClick={(event) => {
                if (props.onClearFilters) {
                  restoreFilterFocus();
                  props.onClearFilters();
                } else {
                  focusModalOpener(event.currentTarget);
                  props.onAddTransaction();
                }
              }}
            >
              {props.onClearFilters ? tTable('empty.clearFilters') : tTable('empty.addCta')}
            </Button>
          </div>
        ) : (
          <div
            className={cn('mt-3 flex flex-col gap-4', props.isNavigatingFilters && 'opacity-50')}
          >
            {dayGroups.map((group) => (
              <section
                key={group.isoDate}
                ref={
                  trackDailySpendable
                    ? (node) => {
                        if (node) dayEls.current.set(group.isoDate, node);
                        else dayEls.current.delete(group.isoDate);
                      }
                    : null
                }
                className="flex flex-col"
              >
                <div className={stitchTransactions.dayHeaderRow}>
                  <h3 className={stitchTransactions.dayHeaderTitle}>{group.formattedDate}</h3>
                  <p className={stitchTransactions.dayHeaderTotalRow} data-testid="day-group-total">
                    {props.hasMore && group.isoDate === dayGroups.at(-1)?.isoDate ? (
                      <span className="mr-1.5 text-xs text-muted-foreground">
                        {tLedger('partialDayTotal')}
                      </span>
                    ) : null}
                    <span className={stitchTransactions.dayHeaderTotalValue}>
                      {group.net >= 0 ? '+' : '−'}
                      {money(Math.abs(group.net))}
                    </span>
                  </p>
                </div>
                <ul className={stitchHome.plainList}>
                  {group.transactions.map((transaction) => (
                    <li key={transaction.id}>
                      <TransactionRow
                        transaction={transaction}
                        accountNames={props.accountNames}
                        selectedAccountId={props.filters.accountId}
                        getCategoryLabel={(key) => getCategoryLabel(props.categories, key)}
                        onEditTransaction={props.onEditTransaction}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {props.hasMore && props.transactions.length > 0 && !props.isNavigatingFilters ? (
          <div className="flex flex-col items-center gap-3 pt-2">
            {props.loadMoreFailed ? (
              <p role="alert" className="text-sm text-expense">
                {tLoadMore('error')}
              </p>
            ) : null}
            <div ref={sentinelRef} className="h-px w-full" aria-hidden />
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full max-w-sm"
              disabled={props.isLoadingMore}
              onClick={props.onLoadMore}
            >
              {props.isLoadingMore ? (
                <>
                  <Spinner data-icon="inline-start" />
                  {tLoadMore('loading')}
                </>
              ) : (
                tLoadMore(props.loadMoreFailed ? 'retry' : 'cta')
              )}
            </Button>
          </div>
        ) : null}

        {!props.hasMore && props.transactions.length > 0 && !props.isNavigatingFilters ? (
          <p className="py-4 text-center text-sm text-muted-foreground" role="status">
            {tLoadMore('end')}
          </p>
        ) : null}

        <FilterDrawer
          open={filtersOpen}
          onOpenChange={setFiltersOpen}
          title={tChips('drawerTitle')}
        >
          <div className={transactionStyles.filters.drawer.body}>
            <TransactionFilters
              key={filterRevision}
              filters={filtersDraft}
              onFiltersChange={setFiltersDraft}
              onValidityChange={setRangeValid}
              categories={props.categories}
              accounts={accounts}
              {...(props.budgetName !== undefined && filtersDraft.budgetId
                ? { budgetName: props.budgetName }
                : {})}
              {...(props.onClearBudgetFilter !== undefined
                ? { onClearBudgetFilter: resetDraftAdvancedFilters }
                : {})}
            />
          </div>
          <div className="flex flex-wrap gap-2 border-t border-border p-4">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 flex-1"
              onClick={resetDraftAdvancedFilters}
            >
              {tFilters('clearAdvanced')}
            </Button>
            <Button
              type="button"
              className="min-h-11 flex-1"
              disabled={!rangeValid}
              onClick={() => {
                (props.onApplyAdvancedFilters ?? props.setFilters)(filtersDraft);
                setFiltersOpen(false);
              }}
            >
              {tFilters('applyFilters')}
            </Button>
          </div>
        </FilterDrawer>
      </HomeDashboardMain>

      <PageFab
        onClick={props.onAddTransaction}
        className="bottom-[calc(6rem+env(safe-area-inset-bottom))]"
        ariaLabel={tTable('empty.addCta')}
        testId="transactions-fab-add"
      />
    </>
  );
}
