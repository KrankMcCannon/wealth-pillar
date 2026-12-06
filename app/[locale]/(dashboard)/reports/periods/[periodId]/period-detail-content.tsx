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
  withReturnTo,
} from '@/lib/navigation/return-to';
import { stitchHome, stitchReports, stitchSurface } from '@/styles/home-design-foundation';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import {
  buildPeriodDetailHref,
  type PeriodDetailView,
} from '@/features/reports/utils/period-detail-navigation';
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
  view: PeriodDetailView;
  backPreset: ReportsTimePreset;
  backCustomStart?: string | undefined;
  backCustomEnd?: string | undefined;
  backScope: ReportsScope;
}

export default function PeriodDetailContent({
  pageDataPromise,
  view,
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
  const detailParams = new URLSearchParams(backQuery);
  if (!returnParams.has('preset')) detailParams.delete('preset');
  const detailQuery = detailParams.toString();
  const originHref =
    parseBudgetCycleReturnTo(returnParams.get('from')) ?? parseReportsReturnTo(returnParams);
  const overviewHref = buildPeriodDetailHref(
    pageData.periodId,
    'overview',
    detailQuery,
    originHref
  );
  const here = buildPeriodDetailHref(pageData.periodId, view, detailQuery, originHref);
  const backHref =
    view === 'overview'
      ? (originHref ?? (backQuery ? `/reports/cycles?${backQuery}` : '/reports/cycles'))
      : overviewHref;
  const previousCycleHref = (periodId: string) =>
    buildPeriodDetailHref(periodId, 'overview', detailQuery, originHref);
  const contributionHref = (category: string, cursor?: string | null) =>
    buildPeriodDetailHref(pageData.periodId, 'activity', detailQuery, originHref, {
      category,
      cursor,
    });
  const transactionsHref = withReturnTo(
    buildPeriodTransactionsHref({
      startDate: pageData.startDate,
      endDate: pageData.endDate,
      userId: pageData.userId,
    }),
    here
  );
  const periodLabel = formatPeriodLabel(pageData.summary, locale, tHome('periodOngoing'));
  const detailTitle =
    view === 'activity'
      ? t('activityPage')
      : view === 'comparison'
        ? t('comparisonPage')
        : t('snapshotPage');
  usePageHeader({ title: view === 'overview' ? periodLabel : detailTitle, backHref });

  const remaining = pageData.summary.remaining;
  const overview = view === 'overview';
  const closed = !pageData.summary.isOpen;
  const hasDrift = pageData.hasSavedSnapshot && !pageData.snapshotMatchesLive;
  const showCorrection =
    closed && pageData.periodBudgets.length > 0 && (hasDrift || !pageData.hasVerifiableEnvelopes);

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
      <HomeDashboardMain id={overview ? 'main-report-period-detail' : `main-report-period-${view}`}>
        <div className={stitchReports.sectionStack}>
          {!overview ? <p className="text-sm text-muted-foreground">{periodLabel}</p> : null}
          {overview ? (
            <section className={stitchHome.briefingPanel} aria-labelledby="period-metrics-heading">
              <div className={stitchHome.overviewHeader}>
                <h2 id="period-metrics-heading" className={stitchHome.scanSectionTitle}>
                  {t(closed ? 'remainingRecalculated' : 'remainingActive')}
                </h2>
                <span className="text-sm text-muted-foreground">
                  {tPeriods(closed ? 'closed' : 'active')}
                </span>
              </div>
              <p
                className={cn(
                  'font-display text-[clamp(1.75rem,7vw,2.5rem)] font-semibold tabular-nums [overflow-wrap:anywhere]',
                  remaining < 0 && stitchHome.amountExpense
                )}
              >
                {formatMoney(remaining)}
              </p>
              <dl className="grid min-w-0 grid-cols-2 gap-3 border-t border-border pt-2">
                <div className="min-w-0">
                  <dt className="text-sm text-muted-foreground">{t('allocatedLabel')}</dt>
                  <dd className="font-semibold tabular-nums [overflow-wrap:anywhere]">
                    {formatMoney(pageData.summary.allocated)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-sm text-muted-foreground">
                    {t(closed ? 'liveSpending' : 'spendLabel')}
                  </dt>
                  <dd className="font-semibold tabular-nums [overflow-wrap:anywhere]">
                    {formatMoney(pageData.summary.spendableSpent)}
                  </dd>
                </div>
              </dl>
              {hasDrift ? (
                <p
                  id="period-snapshot-status"
                  className={stitchReports.incompleteNotice}
                  role="status"
                >
                  {t('snapshotDriftSummary')}
                </p>
              ) : null}
            </section>
          ) : null}

          {overview ? (
            <nav aria-label={t('detailNavigation')} className={stitchReports.periodActionGroup}>
              <PeriodDetailLink
                href={buildPeriodDetailHref(pageData.periodId, 'activity', detailQuery, originHref)}
              >
                {t('activityPage')}
              </PeriodDetailLink>
              {closed ? (
                <>
                  <PeriodDetailLink
                    href={buildPeriodDetailHref(
                      pageData.periodId,
                      'comparison',
                      detailQuery,
                      originHref
                    )}
                  >
                    {t('comparisonPage')}
                  </PeriodDetailLink>
                  <PeriodDetailLink
                    href={buildPeriodDetailHref(
                      pageData.periodId,
                      'snapshot',
                      detailQuery,
                      originHref
                    )}
                  >
                    {t('snapshotPage')}
                  </PeriodDetailLink>
                </>
              ) : null}
            </nav>
          ) : null}

          {view === 'snapshot' && pageData.hasSavedSnapshot ? (
            <section
              aria-labelledby="snapshot-totals-heading"
              className={stitchHome.overviewSection}
            >
              <h2 id="snapshot-totals-heading" className={stitchHome.scanSectionTitle}>
                {t('snapshotTotals')}
              </h2>
              <p className="text-sm text-muted-foreground" role="status">
                {t(hasDrift ? 'snapshotDriftSummary' : 'snapshotUpToDate')}
              </p>
              <div className="min-w-0 overflow-x-auto">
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
              </div>
            </section>
          ) : null}

          {view === 'comparison' ? (
            <section id="budget-cycle-comparison" aria-label={t('comparisonPage')}>
              {pageData.cycleComparisons?.length ? (
                <>
                  <p className="pb-2 text-sm text-muted-foreground">
                    {tHistory('cycleComparisonBasis')}
                  </p>
                  <div className="flex flex-col gap-3">
                    {pageData.cycleComparisons.map((row) => (
                      <div key={row.id}>
                        <h2 className="py-2 font-semibold">{row.name}</h2>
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
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t('comparisonUnavailable')}</p>
              )}
            </section>
          ) : null}

          {view === 'snapshot' ? (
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

          {view === 'activity' ? (
            <>
              <section className={stitchHome.scanSection} aria-labelledby="period-live-categories">
                <h2 className={stitchHome.scanSectionTitle} id="period-live-categories">
                  {t('liveCategories')}
                </h2>
                {pageData.categoryRows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('activityEmpty')}</p>
                ) : null}
                <ul className={stitchHome.plainList}>
                  {pageData.categoryRows.map((row) => (
                    <li key={row.id}>
                      <Link
                        href={contributionHref(row.key)}
                        className={stitchReports.periodRowLink}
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
                  labelFor={(key) =>
                    pageData.categoryRows.find((row) => row.key === key)?.name ?? key
                  }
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

              <PeriodDetailLink href={transactionsHref}>{t('viewTransactions')}</PeriodDetailLink>
            </>
          ) : null}

          {overview ? (
            <div className={stitchReports.periodActions}>
              <SectionDisclosure
                label={tHistory(pageData.summary.isOpen ? 'manageCycle' : 'correctHistory')}
              >
                <p className="mb-2 text-sm text-muted-foreground">
                  {tHistory(pageData.summary.isOpen ? 'manageNote' : 'correctionNote')}
                </p>
                {showCorrection ? (
                  <button
                    type="button"
                    className={stitchSurface.primaryCta}
                    onClick={() => setRecalculateOpen(true)}
                    disabled={isRecalculating}
                    aria-describedby={hasDrift ? 'period-snapshot-status' : undefined}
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
          ) : null}
        </div>
      </HomeDashboardMain>

      {overview ? (
        <>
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
      ) : null}
    </>
  );
}

function PeriodDetailLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} prefetch={false} className={stitchReports.periodActionRow}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
      <ChevronRight className={stitchReports.rankingChevron} aria-hidden />
    </Link>
  );
}
