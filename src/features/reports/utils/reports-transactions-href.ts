import { financialDateKey } from '@/lib/utils/financial-date';
import {
  getCurrentReportingWindow,
  type ReportsTimePreset,
  type ReportsDateRange,
} from '@/features/reports/utils/reporting-window';
import { defaultFiltersState } from '@/features/transactions/components/filters/filter-helpers';
import { buildTransactionsQueryString } from '@/features/transactions/utils/transactions-query';
import type { ReportsScope } from '@/server/use-cases/pages/reports-page.use-case';
import { isSyntheticBudgetPeriodId } from '@/server/use-cases/budget-periods/synthetic-active-period.logic';

export function buildReportsSearchQuery(input: {
  preset: ReportsTimePreset;
  customRange: { start: string; end: string } | null;
  scope: ReportsScope;
  periodsOpen?: boolean;
}): string {
  const params = new URLSearchParams();
  params.set('preset', input.preset);
  if (input.preset === 'custom' && input.customRange) {
    params.set('customStart', input.customRange.start);
    params.set('customEnd', input.customRange.end);
  }
  if (input.scope !== 'all') {
    params.set('member', input.scope);
  }
  if (input.periodsOpen) params.set('periods', 'open');
  return params.toString();
}

export function canOpenPeriodDetail(period: { id: string }): boolean {
  return !isSyntheticBudgetPeriodId(period.id);
}

export function buildReportsPeriodHref(input: {
  periodId: string;
  preset: ReportsTimePreset;
  customRange: { start: string; end: string } | null;
  scope: ReportsScope;
  periodsOpen?: boolean;
}): string {
  const query = buildReportsSearchQuery(input);
  return query
    ? `/reports/periods/${input.periodId}?${query}`
    : `/reports/periods/${input.periodId}`;
}

export function buildPeriodTransactionsHref(input: {
  startDate: string;
  endDate: string;
  userId: string;
  categoryKey?: string;
}): string {
  const qs = buildTransactionsQueryString(
    {
      ...defaultFiltersState,
      searchQuery: '',
      type: input.categoryKey ? 'expense' : 'all',
      dateRange: 'custom',
      categoryKey: input.categoryKey ?? 'all',
      accountId: 'all',
      startDate: input.startDate,
      endDate: input.endDate,
    },
    input.userId
  );
  return `/transactions?${qs}`;
}

export function buildReportsCategoryTransactionsHref(input: {
  preset: ReportsTimePreset;
  customRange: { start: string; end: string } | null;
  scope: ReportsScope;
  categoryKey: string;
  categoryId?: string;
  now?: Date;
  window?: ReportsDateRange;
}): string {
  const resolved = input.window
    ? null
    : getCurrentReportingWindow(input.preset, input.customRange, input.now);
  const window = input.window ?? {
    start: financialDateKey(resolved!.start),
    end: financialDateKey(resolved!.end),
  };
  const params = new URLSearchParams({
    startDate: window.start,
    endDate: window.end,
    category: input.categoryId ?? input.categoryKey,
  });
  if (input.scope !== 'all') params.set('member', input.scope);
  return `/reports/contributions?${params.toString()}`;
}

/** Signed reserve contributions for the effective report window. */
export function buildReportsReserveTransactionsHref(input: {
  preset: ReportsTimePreset;
  customRange: { start: string; end: string } | null;
  scope: ReportsScope;
  now?: Date;
  window?: ReportsDateRange;
}): string {
  const resolved = input.window
    ? null
    : getCurrentReportingWindow(input.preset, input.customRange, input.now);
  const window = input.window ?? {
    start: financialDateKey(resolved!.start),
    end: financialDateKey(resolved!.end),
  };
  const params = new URLSearchParams({ startDate: window.start, endDate: window.end });
  if (input.scope !== 'all') params.set('member', input.scope);
  return `/reports/reserve-contributions?${params.toString()}`;
}
