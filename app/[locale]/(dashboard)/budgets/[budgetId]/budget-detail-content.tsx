'use client';
import { useCurrency } from '@/providers/currency-provider';

import { use, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { HomeDashboardMain } from '@/components/layout/home-dashboard-layout';
import { useSearchParams } from 'next/navigation';
import { parseHomeReturnTo, withReturnTo } from '@/lib/navigation/return-to';
import { usePageHeader } from '@/hooks/use-page-header';
import { EnvelopeCycleComparison } from '@/features/budgets/components/envelope-cycle-comparison';
import { BudgetIncludedCategories } from '@/features/budgets/components/budget-included-categories';
import { Wallet } from 'lucide-react';
import { BudgetCategoryLucideIcon } from '@/features/budgets/components/budget-category-lucide-icon';
import { getBudgetCategoryStatus } from '@/features/budgets/components/budget-category-card';
import { BudgetProgressBar } from '@/features/budgets/components/budget-progress-bar';
import { Link } from '@/i18n/routing';
import { BudgetContributionRows } from '@/features/budgets/components/budget-contribution-rows';
import { useModalState } from '@/lib/navigation/url-state';
import { LiveBudgetDeleteDialog } from '@/features/budgets/components/live-budget-delete-dialog';
import { useEntityFormPermissions } from '@/components/form';
import { formatDateShort } from '@/lib/utils/date-utils';

import type { User } from '@/lib/types';
import type { BudgetDetailPageData } from '@/server/use-cases/pages/budget-detail-page.types';
import { stitchBudgets, stitchHome } from '@/styles/home-design-foundation';
import { cn } from '@/lib/utils';

interface BudgetDetailContentProps {
  currentUser: User;
  pageDataPromise: Promise<BudgetDetailPageData>;
}

export default function BudgetDetailContent({ pageDataPromise }: BudgetDetailContentProps) {
  const { format: formatCurrencyLocale } = useCurrency();

  const pageData = use(pageDataPromise);
  const { budget, progress, periodStart, periodEnd, categoryBreakdown, categories } = pageData;

  const t = useTranslations('Budgets.Detail');
  const ux = useTranslations('Budgets.UX');
  const { groupUsers: users } = useEntityFormPermissions();
  const owner = users.find((u) => u.id === budget.user_id)?.name ?? '';
  const contributions = useTranslations('Budgets.Detail.contributions');
  const locale = useLocale();
  const { openModal } = useModalState();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);

  const status = getBudgetCategoryStatus(progress);

  const homeReturnTo = parseHomeReturnTo(useSearchParams());

  function contributionHref(category?: string | null, cursor?: string | null) {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (homeReturnTo) params.set('from', homeReturnTo);
    if (cursor) params.set('cursor', cursor);
    return `/budgets/${budget.id}${params.size ? '?' + params.toString() : ''}#budget-contributions`;
  }

  const iconWrapClass =
    status === 'over'
      ? stitchBudgets.iconWrapOver
      : status === 'fixed'
        ? stitchBudgets.iconWrapFixed
        : stitchBudgets.iconWrapOnTrack;

  usePageHeader({
    title: budget.description,
    backHref: homeReturnTo ?? `/budgets?user=${encodeURIComponent(budget.user_id)}`,
  });

  return (
    <>
      <HomeDashboardMain
        id="main-budget-detail"
        className="mx-auto max-w-3xl pb-[calc(11rem+env(safe-area-inset-bottom))]"
      >
        <div className={stitchBudgets.mainStack}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {users.length > 1 ? <p className="text-sm font-medium">{owner}</p> : null}
              <p className="text-sm text-muted-foreground">
                {periodStart
                  ? formatDateShort(periodStart, locale) + ' ' + periodStart.slice(0, 4)
                  : '—'}{' '}
                –{' '}
                {periodEnd ? formatDateShort(periodEnd, locale) + ' ' + periodEnd.slice(0, 4) : '—'}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className={stitchHome.viewAllLink}
                onClick={() => openModal('budget', budget.id)}
              >
                {t('editBudget')}
              </button>
              <button
                type="button"
                className={cn(stitchHome.viewAllLink, 'text-destructive')}
                ref={deleteTrigger}
                onClick={() => setConfirmDelete(true)}
              >
                {t('deleteBudget')}
              </button>
            </div>
          </div>

          <section className="flex flex-col gap-3 py-2" aria-label={t('summaryAria')}>
            <div className={stitchBudgets.categoryHeaderRow}>
              <div className={stitchBudgets.categoryTitleRow}>
                <span className={iconWrapClass} aria-hidden>
                  <Wallet className="size-5" />
                </span>
                <h2 className="text-sm font-medium text-muted-foreground">
                  {progress.remaining < 0
                    ? ux('overLabel')
                    : progress.remaining === 0
                      ? ux('reached')
                      : ux('remaining')}
                </h2>
              </div>
              <p
                className={cn(
                  'font-display text-3xl font-semibold tabular-nums tracking-tight',
                  progress.remaining < 0 && 'text-expense',
                  status === 'fixed' && 'text-warning'
                )}
              >
                {formatCurrencyLocale(Math.abs(progress.remaining), locale)}
              </p>
            </div>
            <p className="text-sm tabular-nums text-muted-foreground">
              {formatCurrencyLocale(progress.spent, locale)} {t('metrics.spent')} ·{' '}
              {formatCurrencyLocale(progress.amount, locale)} {t('metrics.limit')}
            </p>
            <BudgetProgressBar
              percent={progress.percentage}
              label={t('progressAria', { percent: Math.round(progress.percentage) })}
              fillClassName={cn(
                status === 'over' && stitchBudgets.progressFillOver,
                status === 'fixed' && stitchBudgets.progressFillFixed,
                status === 'onTrack' && stitchBudgets.progressFillPrimary
              )}
            />
          </section>

          {pageData.cycleComparison ? (
            <EnvelopeCycleComparison
              comparison={pageData.cycleComparison}
              previousHref={
                pageData.cycleComparison.kind === 'compared'
                  ? withReturnTo(
                      `/reports/periods/${pageData.cycleComparison.data.previous.id}`,
                      `/budgets/${budget.id}`
                    )
                  : undefined
              }
            />
          ) : null}

          <BudgetIncludedCategories keys={budget.categories} categories={categories} />
          {categoryBreakdown.length > 0 ? (
            <section className={stitchHome.scanSection} aria-labelledby="budget-categories-heading">
              <h2 id="budget-categories-heading" className={stitchHome.scanSectionTitle}>
                {t('categoriesTitle')}
              </h2>
              <ul className={stitchHome.plainList}>
                {categoryBreakdown.map((item) => (
                  <li key={item.key}>
                    <Link
                      href={contributionHref(item.key)}
                      className={stitchHome.plainRow}
                      aria-current={pageData.selectedCategory === item.key ? 'true' : undefined}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={stitchBudgets.iconWrapOnTrack} aria-hidden>
                          <BudgetCategoryLucideIcon
                            categoryIdentifier={item.key}
                            categories={categories}
                            className="h-5 w-5 shrink-0"
                          />
                        </span>
                        <span className={stitchHome.plainRowTitle}>{item.label}</span>
                      </span>
                      <span className="shrink-0 text-base font-semibold tabular-nums text-foreground">
                        {formatCurrencyLocale(item.spent, locale)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {pageData.selectedCategory ? (
            <Link className={stitchHome.viewAllLink} href={contributionHref()}>
              {contributions('allCategories')}
            </Link>
          ) : null}
          <BudgetContributionRows
            rows={pageData.contributionRows ?? []}
            total={pageData.contributionNet ?? 0}
            formatMoney={(value) => formatCurrencyLocale(value, locale)}
            labelFor={(key) => categoryBreakdown.find((item) => item.key === key)?.label ?? key}
            onEdit={(id) => openModal('transaction', id)}
            isFloored={!pageData.selectedCategory && (pageData.contributionNet ?? 0) < 0}
            nextHref={
              pageData.nextCursor
                ? contributionHref(pageData.selectedCategory, pageData.nextCursor)
                : null
            }
            previousHref={
              pageData.isContinuation ? contributionHref(pageData.selectedCategory) : null
            }
          />
        </div>
        {confirmDelete ? (
          <LiveBudgetDeleteDialog
            budgetId={budget.id}
            ownerId={budget.user_id}
            onClose={() => {
              setConfirmDelete(false);
              requestAnimationFrame(() => deleteTrigger.current?.focus());
            }}
          />
        ) : null}
      </HomeDashboardMain>
    </>
  );
}
