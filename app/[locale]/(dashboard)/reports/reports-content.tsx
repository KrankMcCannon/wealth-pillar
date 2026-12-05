'use client';

import { use, useCallback, useMemo, useState, useTransition } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useRouter, usePathname } from '@/i18n/routing';
import { HomeDashboardMain } from '@/components/layout';
import { usePageHeader } from '@/hooks/use-page-header';
import type { ReportsPageData } from '@/server/use-cases/pages/reports-page.use-case';
import type { User } from '@/lib/types';
import { stitchReports } from '@/styles/home-design-foundation';
import { SectionDisclosure } from '@/components/shared/section-disclosure';
import { pathWithoutReturnTo, withReturnTo } from '@/lib/navigation/return-to';
import UserSelector from '@/components/shared/user-selector';
import { ReportsTimeFilter } from '@/features/reports/components/reports-time-filter';
import { ReportSpendingChanges } from '@/features/reports/components/report-spending-changes';
import { ReportsHero } from '@/features/reports/components/reports-hero';
import { ReserveSection } from '@/features/reports/components/reserve-section';
import { TopExpensesRanking } from '@/features/reports/components/top-expenses-ranking';
import { AccountBreakdownSection } from '@/features/reports/components/account-breakdown-section';
import { ReportPeriodsDetails } from '@/features/reports/components/report-periods-details';
import {
  buildReportsCategoryTransactionsHref,
  buildReportsPeriodHref,
  buildReportsReserveTransactionsHref,
  buildReportsSearchQuery,
} from '@/features/reports/utils/reports-transactions-href';
import type {
  ReportsDateRange,
  ReportsTimePreset,
} from '@/features/reports/utils/reporting-window';

interface ReportsContentProps {
  currentUser: User;
  groupUsers: User[];
  reportsBundlePromise: Promise<ReportsPageData>;
  initialPreset: ReportsTimePreset;
  initialCustomStart?: string | undefined;
  initialCustomEnd?: string | undefined;
}

export default function ReportsContent({
  currentUser,
  groupUsers,
  reportsBundlePromise,
  initialPreset,
  initialCustomStart,
  initialCustomEnd,
}: ReportsContentProps) {
  const data = use(reportsBundlePromise);
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();

  const t = useTranslations('ReportsContent');
  const formatter = useFormatter();
  const formatRange = (range: ReportsDateRange) =>
    formatter.dateTimeRange(
      new Date(`${range.start}T12:00:00Z`),
      new Date(`${range.end}T12:00:00Z`),
      { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Rome' }
    );

  const preset = initialPreset;
  const customRange = useMemo(
    () =>
      initialCustomStart && initialCustomEnd
        ? { start: initialCustomStart, end: initialCustomEnd }
        : null,
    [initialCustomStart, initialCustomEnd]
  );
  const appliedTime = useMemo(() => ({ preset, customRange }), [preset, customRange]);
  const [timeSelection, setTimeSelection] = useState({ applied: appliedTime, value: appliedTime });
  if (timeSelection.applied !== appliedTime) {
    setTimeSelection({ applied: appliedTime, value: appliedTime });
  }
  const requestedTime = timeSelection.value;
  const searchParams = useSearchParams();
  const selectedScope = data.scope;
  const insightsOpen = searchParams.get('periods') === 'open';

  const handleInsightsToggle = useCallback(
    (open: boolean) => {
      if (open === insightsOpen) return;
      const query = buildReportsSearchQuery({
        preset,
        customRange,
        scope: selectedScope,
        periodsOpen: open,
      });
      window.history.pushState(null, '', `?${query}`);
    },
    [preset, customRange, selectedScope, insightsOpen]
  );

  const pushTimeParams = useCallback(
    (next: { preset?: ReportsTimePreset; customStart?: string; customEnd?: string }) => {
      const nextPreset = next.preset ?? preset;
      const nextCustom =
        next.customStart && next.customEnd
          ? { start: next.customStart, end: next.customEnd }
          : nextPreset === 'custom'
            ? customRange
            : null;
      const query = buildReportsSearchQuery({
        preset: nextPreset,
        customRange: nextCustom,
        scope: selectedScope,
        periodsOpen: insightsOpen,
      });
      setTimeSelection({
        applied: appliedTime,
        value: { preset: nextPreset, customRange: nextCustom },
      });
      startTransition(() => {
        router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
      });
    },
    [pathname, preset, customRange, selectedScope, insightsOpen, router, appliedTime]
  );

  const handlePresetChange = useCallback(
    (p: ReportsTimePreset) => {
      if (p !== 'custom') {
        pushTimeParams({ preset: p });
      }
    },
    [pushTimeParams]
  );

  const handleScopeChange = useCallback(
    (next: string) => {
      if (currentUser.role === 'member' || next === selectedScope) return;
      if (next !== 'all' && !groupUsers.some(({ id }) => id === next)) return;
      const query = buildReportsSearchQuery({
        preset,
        customRange,
        scope: next,
        periodsOpen: insightsOpen,
      });
      startTransition(() => router.push(`${pathname}?${query}`, { scroll: false }));
    },
    [
      currentUser.role,
      selectedScope,
      groupUsers,
      preset,
      customRange,
      insightsOpen,
      router,
      pathname,
    ]
  );

  const section = data.section;
  const here = pathWithoutReturnTo(
    '/reports',
    buildReportsSearchQuery({
      preset,
      customRange,
      scope: selectedScope,
      periodsOpen: insightsOpen,
    })
  );

  usePageHeader({
    title: t('headerTitle'),
  });

  return (
    <div className="flex min-h-0 w-full flex-col">
      <ReportsTimeFilter
        value={requestedTime.preset}
        onChange={handlePresetChange}
        customRange={requestedTime.customRange}
        onCustomApply={(start, end) => {
          pushTimeParams({ preset: 'custom', customStart: start, customEnd: end });
        }}
      >
        <fieldset disabled={isPending} aria-label={t('scopeLabel')} className="min-w-0">
          <UserSelector
            hideTitle
            currentUser={currentUser}
            users={groupUsers}
            value={selectedScope}
            onChange={handleScopeChange}
            showAllOption
          />
        </fieldset>
      </ReportsTimeFilter>

      <div
        className="mx-auto w-full max-w-5xl px-4 py-2 text-sm text-muted-foreground"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <span>
          {isPending ? t('updating') : t('periodLabel', { range: formatRange(data.currentWindow) })}
        </span>
        {isPending ? (
          <span className="mt-1 block">
            {t('previousData', { range: formatRange(data.currentWindow) })}
          </span>
        ) : null}
      </div>
      <HomeDashboardMain id="main-reports" ariaBusy={isPending} className="pt-2">
        <div className={stitchReports.sectionStack}>
          <ReportsHero
            netFlow={section.netFlow}
            income={section.income}
            expenses={section.expenses}
          />

          <a
            href="#reports-spending-comparison"
            className="inline-flex min-h-11 w-fit items-center rounded-sm text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
          >
            {t('dateComparisonEntry')}
          </a>
          <div className="min-w-0 space-y-4">
            <TopExpensesRanking
              items={section.topExpenses}
              periodExpenses={section.expenses}
              hrefForCategory={(categoryKey, categoryId) =>
                withReturnTo(
                  buildReportsCategoryTransactionsHref({
                    preset,
                    customRange,
                    scope: selectedScope,
                    categoryKey,
                    categoryId,
                    window: data.currentWindow,
                  }),
                  here
                )
              }
            />

            <div
              id="reports-spending-comparison"
              tabIndex={-1}
              className="min-w-0 scroll-mt-36 focus-visible:outline-2 focus-visible:outline-ring"
            >
              {data.comparison && data.comparisonWindow && data.comparisonCurrentWindow ? (
                <ReportSpendingChanges
                  comparison={data.comparison}
                  basis={t(
                    data.comparisonMode === 'fullCalendar'
                      ? 'comparisonFullCalendar'
                      : data.comparisonMode === 'toDate'
                        ? 'comparisonToDate'
                        : 'comparisonPreviousRange'
                  )}
                  limitation={
                    data.comparisonCurrentWindow.end !== data.currentWindow.end
                      ? t('comparisonLimited')
                      : undefined
                  }
                  periods={{
                    current: formatRange(data.comparisonCurrentWindow),
                    previous: formatRange(data.comparisonWindow),
                  }}
                  href={(driver, side) =>
                    withReturnTo(
                      buildReportsCategoryTransactionsHref({
                        preset,
                        customRange,
                        scope: selectedScope,
                        categoryKey: driver.key,
                        categoryId: driver.id,
                        window:
                          side === 'current'
                            ? data.comparisonCurrentWindow!
                            : data.comparisonWindow!,
                      }),
                      here
                    )
                  }
                />
              ) : (
                <section aria-labelledby="reports-comparison-empty" className="space-y-2">
                  <h2 id="reports-comparison-empty" className="font-semibold">
                    {t('dateComparisonEntry')}
                  </h2>
                  <p className="text-sm text-muted-foreground">{t('dateComparisonUnavailable')}</p>
                </section>
              )}
            </div>
          </div>

          <ReserveSection
            savings={section.netSavings}
            movementsHref={withReturnTo(
              buildReportsReserveTransactionsHref({
                preset,
                customRange,
                scope: selectedScope,
                window: data.currentWindow,
              }),
              here
            )}
          />

          <div className="min-w-0 divide-y divide-border/40 rounded-xl border border-border/60 px-3">
            <SectionDisclosure
              id="budget-periods"
              label={t('budgetCyclesEntry')}
              className="scroll-mt-36"
              open={insightsOpen}
              onToggle={(event) => handleInsightsToggle(event.currentTarget.open)}
            >
              {insightsOpen ? (
                <div className="flex flex-col gap-3">
                  <ReportPeriodsDetails
                    key={`${data.currentWindow.start}:${data.currentWindow.end}`}
                    window={data.currentWindow}
                    scope={selectedScope}
                    users={groupUsers}
                    viewerId={currentUser.id}
                    hrefForPeriod={(period) =>
                      buildReportsPeriodHref({
                        periodId: period.id,
                        preset,
                        customRange,
                        scope: selectedScope,
                        periodsOpen: insightsOpen,
                      })
                    }
                  />
                </div>
              ) : null}
            </SectionDisclosure>
            <SectionDisclosure label={t('accountDetailsTitle')}>
              <AccountBreakdownSection
                rows={section.accountBreakdown}
                totalWealth={section.totalWealth}
              />
            </SectionDisclosure>
          </div>
        </div>
      </HomeDashboardMain>
    </div>
  );
}
