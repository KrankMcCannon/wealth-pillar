'use client';

import { use, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { HomeDashboardMain } from '@/components/layout';
import { ConfirmationDialog } from '@/components/shared/confirmation-dialog';
import { useSearchParams } from 'next/navigation';
import { SectionDisclosure } from '@/components/shared/section-disclosure';
import { EnvelopeCycleComparison } from '@/features/budgets/components/envelope-cycle-comparison';
import { useFinancialCommand } from '@/hooks/use-financial-command';
import { usePageHeader } from '@/hooks/use-page-header';
import { toast } from '@/hooks/use-toast';
import { useRouter } from '@/i18n/routing';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import {
  parseBudgetCycleReturnTo,
  parseReportsReturnTo,
  pathWithoutReturnTo,
  withReturnTo,
} from '@/lib/navigation/return-to';
import { stitchHome, stitchReports, stitchSurface } from '@/styles/home-design-foundation';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import { formatPeriodLabel } from '@/features/reports/utils/format-period-label';
import { BudgetContributionRows } from '@/features/budgets/components/budget-contribution-rows';
import {
  buildPeriodTransactionsHref,
  buildReportsSearchQuery,
} from '@/features/reports/utils/reports-transactions-href';
import type { ReportsTimePreset } from '@/features/reports/utils/reporting-window';
import type { ReportsScope } from '@/server/use-cases/pages/reports-page.use-case';
import type { ReportPeriodDetailPageData } from '@/server/use-cases/pages/report-period-detail-page.use-case';
import EditClosingDateModal from '@/features/budgets/components/edit-closing-date-modal';
import BudgetFormModal from '@/features/budgets/components/budget-form-modal';
import { BudgetCategoryCard } from '@/features/budgets/components/budget-category-card';
import {
  recalculateClosedPeriodAction,
  rewindClosedPeriodAction,
} from '@/features/budgets/actions/budget-period-actions';

function CompareRow({
  label,
  stored,
  live,
  formatMoney,
}: {
  label: string;
  stored: number;
  live: number;
  formatMoney: (value: number) => string;
}) {
  const storedLabel = formatMoney(stored);
  const liveLabel = formatMoney(live);
  const drifted = storedLabel !== liveLabel;

  return (
    <tr>
      <th scope="row" className={stitchReports.periodCompareRowLabel}>
        {label}
      </th>
      <td className={stitchReports.periodCompareCell}>{storedLabel}</td>
      <td
        className={cn(
          drifted ? stitchReports.periodCompareCellDrift : stitchReports.periodCompareCellLive,
          'pl-3'
        )}
      >
        {liveLabel}
      </td>
    </tr>
  );
}

interface PeriodDetailContentProps {
  pageDataPromise: Promise<ReportPeriodDetailPageData>;
  backPreset: ReportsTimePreset;
  backCustomStart?: string | undefined;
  backCustomEnd?: string | undefined;
  backScope: ReportsScope;
}

export default function PeriodDetailContent({
  pageDataPromise,
  backPreset,
  backCustomStart,
  backCustomEnd,
  backScope,
}: PeriodDetailContentProps) {
  const pageData = use(pageDataPromise);
  const t = useTranslations('Reports.PeriodDetail');
  const tPeriods = useTranslations('Reports.BudgetPeriods');
  const tStatus = useTranslations('FormStatus');
  const financialCommand = useFinancialCommand();
  const tHistory = useTranslations('Budgets.History');
  const tHome = useTranslations('Budgets.HomeSection');
  const locale = useLocale();
  const router = useRouter();
  const { format: formatMoney } = useFormatCurrency();

  const [recalculateOpen, setRecalculateOpen] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [budgetFormOpen, setBudgetFormOpen] = useState(false);
  const [budgetEditId, setBudgetEditId] = useState<string | null>(null);

  const backQuery = buildReportsSearchQuery({
    preset: backPreset,
    customRange:
      backPreset === 'custom' && backCustomStart && backCustomEnd
        ? { start: backCustomStart, end: backCustomEnd }
        : null,
    scope: backScope,
  });
  const returnParams = useSearchParams();
  const originHref =
    parseBudgetCycleReturnTo(returnParams.get('from')) ?? parseReportsReturnTo(returnParams);
  const backHref = originHref ?? (backQuery ? `/reports/cycles?${backQuery}` : '/reports/cycles');
  const hereBase = pathWithoutReturnTo(`/reports/periods/${pageData.periodId}`, backQuery);
  const here = originHref ? withReturnTo(hereBase, originHref) : hereBase;

  function previousCycleHref(periodId: string) {
    const href = pathWithoutReturnTo(`/reports/periods/${periodId}`, backQuery);
    return originHref ? withReturnTo(href, originHref) : href;
  }

  const contributionHref = (category: string, cursor?: string | null) => {
    const params = new URLSearchParams(backQuery);
    if (originHref) params.set('from', originHref);
    params.set('category', category);
    if (cursor) params.set('cursor', cursor);
    return `/reports/periods/${pageData.periodId}?${params}#budget-contributions`;
  };
  const transactionsHref = withReturnTo(
    buildPeriodTransactionsHref({
      startDate: pageData.startDate,
      endDate: pageData.endDate,
      userId: pageData.userId,
    }),
    here
  );

  usePageHeader({
    title: formatPeriodLabel(pageData.summary, locale, tHome('periodOngoing')),
    backHref,
  });

  const remaining = pageData.summary.remaining;
  const remainingSigned = `${remaining > 0 ? '+' : ''}${formatMoney(remaining)}`;

  const handleRecalculate = async () => {
    if (isRecalculating) return;
    setIsRecalculating(true);
    try {
      const result = await financialCommand(
        'recalculateClosedPeriodAction',
        [pageData.userId, pageData.periodId, locale],
        (operationId, args) => recalculateClosedPeriodAction(...args, operationId)
      );
      if (result.error || !result.data) {
        toast({
          title: t('toast.recalculateErrorTitle'),
          description:
            result.errorCode === 'OUTCOME_UNKNOWN'
              ? tStatus('pending')
              : (result.error ?? t('toast.recalculateErrorDescription')),
          variant: 'destructive',
        });
        return;
      }
      setRecalculateOpen(false);
      router.refresh();
      toast({
        title: t('toast.recalculateSuccessTitle'),
        description: t('toast.recalculateSuccessDescription'),
        variant: 'success',
      });
    } catch {
      toast({
        title: t('toast.recalculateErrorTitle'),
        description: tStatus('pending'),
        variant: 'destructive',
      });
    } finally {
      setIsRecalculating(false);
    }
  };

  const handleRewind = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      const result = await financialCommand(
        'rewindClosedPeriodAction',
        [pageData.userId, pageData.periodId, locale],
        (operationId, args) => rewindClosedPeriodAction(...args, operationId)
      );
      if (result.error || !result.data) {
        toast({
          title: t('toast.deleteErrorTitle'),
          description:
            result.errorCode === 'OUTCOME_UNKNOWN'
              ? tStatus('pending')
              : (result.error ?? t('toast.deleteErrorDescription')),
          variant: 'destructive',
        });
        return;
      }
      setDeleteOpen(false);
      toast({
        title: t('toast.deleteSuccessTitle'),
        description: t('toast.deleteSuccessDescription'),
        variant: 'success',
      });
      router.push(backHref, { scroll: false });
      router.refresh();
    } catch {
      toast({
        title: t('toast.deleteErrorTitle'),
        description: tStatus('pending'),
        variant: 'destructive',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <HomeDashboardMain id="main-report-period-detail">
        <div className={stitchReports.sectionStack}>
          <section className={stitchHome.scanSection} aria-labelledby="period-metrics-heading">
            <div className={stitchHome.scanSectionHeader}>
              <h2 id="period-metrics-heading" className={stitchHome.scanSectionTitle}>
                {t('metricsTitle')}
              </h2>
              <div className="flex min-w-0 flex-col items-end gap-1 text-right">
                <span className="text-sm text-muted-foreground">
                  {t(pageData.summary.isOpen ? 'remainingActive' : 'remainingRecalculated')}
                </span>
                <span
                  className={cn(
                    'text-base font-semibold tabular-nums',
                    remaining < 0 ? stitchHome.amountExpense : stitchHome.amountIncome
                  )}
                  aria-label={`${remaining < 0 ? tPeriods('badgeOverBudget') : tPeriods('badgeOnTrack')} ${remainingSigned}`}
                >
                  {remainingSigned}
                </span>
              </div>
            </div>
            <p className="text-sm font-medium text-muted-foreground">
              {tPeriods(pageData.summary.isOpen ? 'active' : 'closed')}
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-3">
              <div>
                <dt className="text-sm text-muted-foreground">{t('allocatedLabel')}</dt>
                <dd className="font-semibold tabular-nums">
                  {formatMoney(pageData.summary.allocated)}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">
                  {t(pageData.summary.isOpen ? 'spendLabel' : 'liveSpending')}
                </dt>
                <dd className="font-semibold tabular-nums">
                  {formatMoney(pageData.summary.spendableSpent)}
                </dd>
              </div>
              {pageData.hasSavedSnapshot ? (
                <div>
                  <dt className="text-sm text-muted-foreground">{t('savedSpending')}</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatMoney(pageData.storedAmounts.spendableSpent)}
                  </dd>
                </div>
              ) : null}
            </dl>
            {!pageData.hasSavedSnapshot ? null : pageData.snapshotMatchesLive ? (
              <p id="period-snapshot-status" className="sr-only" role="status">
                {t('snapshotUpToDate')}
              </p>
            ) : (
              <>
                <p
                  id="period-snapshot-status"
                  className={stitchReports.incompleteNotice}
                  role="status"
                >
                  {t('snapshotOutOfDate')}
                </p>
                <table className={stitchReports.periodCompareTable}>
                  <thead>
                    <tr>
                      <td />
                      <th scope="col" className={stitchReports.periodCompareHead}>
                        {t('savedColumn')}
                      </th>
                      <th scope="col" className={cn(stitchReports.periodCompareHead, 'pl-3')}>
                        {t('liveColumn')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <CompareRow
                      label={t('spendLabel')}
                      stored={pageData.storedAmounts.spendableSpent}
                      live={pageData.liveAmounts.spendableSpent}
                      formatMoney={formatMoney}
                    />
                  </tbody>
                </table>
              </>
            )}
          </section>

          {!pageData.summary.isOpen && pageData.cycleComparisons?.length ? (
            <SectionDisclosure
              id="budget-cycle-comparison"
              label={tHistory('comparePrevious')}
              className="scroll-mt-24 rounded-xl border border-border/60 px-3"
            >
              <p className="pb-2 text-sm text-muted-foreground">
                {tHistory('cycleComparisonBasis')}
              </p>
              <div className="flex flex-col gap-3">
                {pageData.cycleComparisons.map((row) => (
                  <div key={row.id}>
                    <h3 className="py-2 font-semibold">{row.name}</h3>
                    <EnvelopeCycleComparison
                      comparison={row.comparison}
                      currentIsClosed
                      previousHref={
                        row.comparison.kind === 'compared'
                          ? previousCycleHref(row.comparison.data.previous.id)
                          : undefined
                      }
                    />
                  </div>
                ))}
              </div>
            </SectionDisclosure>
          ) : null}

          {!pageData.summary.isOpen ? (
            <section className={stitchHome.briefingPanel} aria-labelledby="frozen-envelope-heading">
              <h2 id="frozen-envelope-heading" className={stitchHome.scanSectionTitle}>
                {tHistory('savedEnvelopes')}
              </h2>
              {pageData.snapshotRecordedAt ? (
                <p className="text-sm text-muted-foreground">
                  {tHistory('savedOn', {
                    date: new Intl.DateTimeFormat(locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: 'Europe/Rome',
                    }).format(new Date(pageData.snapshotRecordedAt)),
                  })}
                </p>
              ) : null}
              {pageData.frozenEnvelopes?.length ? (
                <ul className="divide-y divide-border/60">
                  {pageData.frozenEnvelopes.map((row) => (
                    <li key={row.id} className={stitchHome.plainRow}>
                      <span className="min-w-0 break-words">{row.name}</span>
                      <span className="text-right text-sm tabular-nums">
                        {tHistory('spentAndLimit', {
                          spent: formatMoney(row.spent),
                          limit: formatMoney(row.allocated),
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {tHistory(pageData.frozenEnvelopes ? 'emptyEnvelopes' : 'unverifiedEnvelopes')}
                </p>
              )}
            </section>
          ) : null}

          <section className={stitchHome.scanSection} aria-labelledby="period-live-categories">
            <h2 className={stitchHome.scanSectionTitle} id="period-live-categories">
              {t('liveCategories')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('liveCategoryNote')}</p>
            <ul className={stitchHome.plainList}>
              {pageData.categoryRows.map((row) => (
                <li key={row.id}>
                  <Link
                    href={contributionHref(row.key)}
                    className={stitchHome.plainRow}
                    aria-current={pageData.selectedCategory === row.key ? 'true' : undefined}
                  >
                    <span className={stitchHome.plainRowTitle}>{row.name}</span>
                    <span className="font-semibold tabular-nums">{formatMoney(row.total)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          {pageData.selectedCategory && pageData.liveContributions ? (
            <BudgetContributionRows
              rows={pageData.liveContributions.rows}
              total={pageData.liveAmounts.categorySpending[pageData.selectedCategory] ?? 0}
              formatMoney={formatMoney}
              labelFor={(key) => pageData.categoryRows.find((row) => row.key === key)?.name ?? key}
              isFloored={false}
              nextHref={
                pageData.liveContributions.nextCursor
                  ? contributionHref(
                      pageData.selectedCategory,
                      pageData.liveContributions.nextCursor
                    )
                  : null
              }
              previousHref={
                pageData.isContinuation ? contributionHref(pageData.selectedCategory) : null
              }
            />
          ) : null}

          <div className={stitchReports.periodActions}>
            <Link href={transactionsHref} className={stitchReports.periodActionRow}>
              <span>{t('viewTransactions')}</span>
              <ChevronRight className={stitchReports.rankingChevron} aria-hidden />
            </Link>
            <SectionDisclosure
              label={tHistory(pageData.summary.isOpen ? 'manageCycle' : 'correctHistory')}
            >
              <p className="mb-2 text-sm text-muted-foreground">
                {tHistory(pageData.summary.isOpen ? 'manageNote' : 'correctionNote')}
              </p>
              {!pageData.summary.isOpen &&
              pageData.periodBudgets.length > 0 &&
              (!pageData.snapshotMatchesLive || !pageData.frozenEnvelopes) ? (
                <button
                  type="button"
                  className={stitchSurface.primaryCta}
                  onClick={() => setRecalculateOpen(true)}
                  disabled={isRecalculating}
                  aria-describedby="period-snapshot-status"
                >
                  {isRecalculating ? t('recalculating') : t('recalculate')}
                </button>
              ) : null}
              <button
                type="button"
                className={stitchReports.periodActionRow}
                onClick={() => setEditOpen(true)}
              >
                <span>{t('editDates')}</span>
                <ChevronRight className={stitchReports.rankingChevron} aria-hidden />
              </button>
              {!pageData.summary.isOpen ? (
                <button
                  type="button"
                  className={stitchReports.periodActionRow}
                  onClick={() => {
                    setBudgetEditId(null);
                    setBudgetFormOpen(true);
                  }}
                >
                  <span>{t('addBudget')}</span>
                  <ChevronRight className={stitchReports.rankingChevron} aria-hidden />
                </button>
              ) : null}
              {!pageData.summary.isOpen ? (
                <section
                  className={stitchHome.scanSection}
                  aria-labelledby="period-budgets-heading"
                >
                  <h2 id="period-budgets-heading" className={stitchHome.scanSectionTitle}>
                    {t('budgetsTitle')}
                  </h2>
                  {pageData.budgetProgress.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('budgetsEmpty')}</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {pageData.budgetProgress.map((progress) => (
                        <BudgetCategoryCard
                          key={progress.id}
                          progress={progress}
                          categories={pageData.categories}
                          isSelected={false}
                          onPress={() => {
                            setBudgetEditId(progress.id);
                            setBudgetFormOpen(true);
                          }}
                        />
                      ))}
                    </div>
                  )}
                </section>
              ) : null}
            </SectionDisclosure>
            {pageData.summary.isOpen ? (
              <div className={stitchReports.periodDangerWrap}>
                {pageData.canRewind ? (
                  <button
                    type="button"
                    className={cn(stitchSurface.dangerButton, stitchReports.periodActionDanger)}
                    onClick={() => setDeleteOpen(true)}
                  >
                    {t('deleteAndReopen')}
                  </button>
                ) : (
                  <p className="text-sm text-muted-foreground">{t('deleteDisabled')}</p>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </HomeDashboardMain>

      <EditClosingDateModal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        userId={pageData.userId}
        editStart
        editEnd={!pageData.summary.isOpen}
        period={{
          id: pageData.periodId,
          start_date: pageData.startDate,
          end_date: pageData.summary.isOpen ? null : pageData.endDate,
        }}
      />

      {budgetFormOpen && !pageData.summary.isOpen ? (
        <BudgetFormModal
          isOpen
          onClose={() => {
            setBudgetFormOpen(false);
            setBudgetEditId(null);
          }}
          editId={budgetEditId}
          periodId={pageData.periodId}
          periodUserId={pageData.userId}
          periodBudgets={pageData.periodBudgets}
        />
      ) : null}

      <ConfirmationDialog
        isOpen={recalculateOpen}
        onCancel={() => setRecalculateOpen(false)}
        onConfirm={handleRecalculate}
        title={tHistory('confirmCorrection')}
        message={tHistory('confirmCorrectionNote')}
        confirmText={t('recalculate')}
        isLoading={isRecalculating}
      />
      <ConfirmationDialog
        isOpen={deleteOpen}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={handleRewind}
        title={t('deleteConfirmTitleOpen')}
        message={t('deleteConfirmMessageOpen')}
        confirmText={t('deleteAndReopen')}
        variant="destructive"
        isLoading={isDeleting}
      />
    </>
  );
}
