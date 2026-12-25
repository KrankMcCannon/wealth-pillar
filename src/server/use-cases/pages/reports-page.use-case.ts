import { consistentFinancialRead } from '@/server/repositories/db-executor';
import { withDatabaseOperation } from '@/server/db/telemetry';
import { cacheLife, cacheTag } from 'next/cache';
import { moneyToMinorUnits } from '@/lib/utils/exact-money';
import { financialDateTime, financialDateKey } from '@/lib/utils/financial-date';
import { CACHE_TAGS } from '@/lib/cache/config';
import { AccessScope } from '@/lib/permissions/access-scope';
import {
  getReportsPageContextUseCase,
  getReportWindowInputs,
  resolveYtdBudgetStart,
} from '../reports/reports.use-cases';
import {
  buildReportsSectionViewModel,
  buildReportsComparison,
  prepareReportsCalculations,
  type DateWindow,
  type ReportsSectionViewModel,
  type ReportsComparison,
} from '../reports/report.logic';
import {
  resolveReportComparison,
  getComparisonReportingWindow,
  getCurrentReportingWindow,
  DEFAULT_REPORTS_PRESET,
  type ReportsTimePreset,
  type ReportsDateRange,
  type ReportComparisonMode,
} from '@/features/reports/utils/reporting-window';
import type { User } from '@/lib/types';

// Framework-free IDs keep scope and cache projections explicit across routes.
export type ReportsView = 'overview' | 'comparison' | 'categories' | 'cycles';
export const REPORT_CATEGORY_PREVIEW_SIZE = 3;

export type ReportsScope = 'all' | string;

export interface ReportsPageParams {
  preset?: ReportsTimePreset | undefined;
  customStart?: string | undefined;
  customEnd?: string | undefined;
  memberUserId?: string | undefined;
  view?: ReportsView | undefined;
}

export interface ReportsPageData {
  section: ReportsSectionViewModel;
  categoryPreview?: { hasMore: boolean; positiveCents: string } | undefined;
  comparison: ReportsComparison | null;
  comparisonMode: ReportComparisonMode | null;
  scope: ReportsScope;
  preset: ReportsTimePreset;
  currentWindow: ReportsDateRange;
  comparisonCurrentWindow: ReportsDateRange | null;
  comparisonWindow: ReportsDateRange | null;
}

function dateRange(input: DateWindow): ReportsDateRange {
  return { start: financialDateKey(input.start), end: financialDateKey(input.end) };
}

async function getCachedReportsPageData(
  groupId: string,
  calendarDay: string,
  requestedScope: string | undefined,
  params: Omit<ReportsPageParams, 'memberUserId'>
): Promise<ReportsPageData> {
  'use cache';
  cacheLife('minutes');
  cacheTag(
    `group:${groupId}:transactions`,
    `group:${groupId}:accounts`,
    CACHE_TAGS.GROUP_USERS(groupId)
  );
  cacheTag(`group:${groupId}:categories`, 'group:00000000-0000-0000-0000-000000000000:categories');

  return consistentFinancialRead(async () => {
    const preset = params.preset ?? DEFAULT_REPORTS_PRESET;
    const customRange =
      params.customStart && params.customEnd
        ? { start: params.customStart, end: params.customEnd }
        : null;
    const now = financialDateTime(calendarDay).startOf('day').toJSDate();

    // An individual report only needs that person's YTD period anchor.
    const relevantIds = requestedScope ? [requestedScope] : undefined;
    const { accounts, periods, categories, users } = await getReportsPageContextUseCase(
      groupId,
      relevantIds,
      preset === 'ytd'
    );
    const userIds = users.map((u) => u.id);
    if (requestedScope && !userIds.includes(requestedScope)) throw new Error('NOT_FOUND');
    if (preset === 'ytd') {
      cacheTag(CACHE_TAGS.BUDGET_PERIODS);
      for (const id of userIds) cacheTag(CACHE_TAGS.USER_BUDGET_PERIODS(id));
    }

    let current = getCurrentReportingWindow(preset, customRange, now);
    let previous = getComparisonReportingWindow(preset, current, now);
    if (preset === 'ytd') {
      const anchor = resolveYtdBudgetStart(periods, now);
      if (anchor) {
        current = { ...current, start: financialDateTime(anchor).startOf('day').toJSDate() };
        previous = {
          start: financialDateTime(current.start).minus({ years: 1 }).startOf('day').toJSDate(),
          end: financialDateTime(current.end).minus({ years: 1 }).endOf('day').toJSDate(),
        };
      }
    }

    const matched =
      params.view !== undefined && params.view !== 'comparison'
        ? null
        : resolveReportComparison(preset, current, previous, now);
    const shorten = matched !== null && matched.current.end.getTime() !== current.end.getTime();
    const [headline = [], prior = [], shortened = []] =
      params.view === 'cycles'
        ? []
        : await getReportWindowInputs(
            groupId,
            [current, matched?.previous, shorten ? matched?.current : undefined],
            accounts,
            requestedScope
          );

    const prepared = prepareReportsCalculations(headline, accounts, [current]);
    const section = buildReportsSectionViewModel(
      headline,
      accounts,
      categories,
      userIds,
      current,
      null,
      requestedScope,
      undefined,
      prepared
    );
    return {
      section:
        params.view === 'overview'
          ? { ...section, topExpenses: section.topExpenses.slice(0, REPORT_CATEGORY_PREVIEW_SIZE) }
          : section,
      ...(params.view === 'overview'
        ? {
            categoryPreview: {
              hasMore: section.topExpenses.length > REPORT_CATEGORY_PREVIEW_SIZE,
              positiveCents: section.topExpenses
                .reduce(
                  (sum, item) => sum + (item.total > 0 ? moneyToMinorUnits(item.total) : BigInt(0)),
                  BigInt(0)
                )
                .toString(),
            },
          }
        : {}),
      comparison: matched
        ? buildReportsComparison(
            shorten ? shortened : headline,
            prior,
            accounts,
            categories,
            matched.current,
            matched.previous,
            requestedScope,
            shorten ? undefined : prepared
          )
        : null,
      comparisonMode: matched?.mode ?? null,
      scope: requestedScope ?? 'all',
      preset,
      currentWindow: dateRange(current),
      comparisonCurrentWindow: matched ? dateRange(matched.current) : null,
      comparisonWindow: matched ? dateRange(matched.previous) : null,
    };
  });
}

export async function getReportsPageDataUseCase(
  groupId: string,
  groupUserIds: string[],
  currentUser: User,
  params: ReportsPageParams = {}
): Promise<ReportsPageData> {
  if (!groupId || currentUser.group_id !== groupId) throw new Error('NOT_FOUND');
  const scope = AccessScope.for(currentUser);
  const { memberUserId, ...financial } = params;
  const allowedIds = scope.isAdmin
    ? [...new Set([currentUser.id, ...groupUserIds])].sort()
    : [currentUser.id];
  const requestedScope = scope.isAdmin
    ? memberUserId && allowedIds.includes(memberUserId)
      ? memberUserId
      : undefined
    : currentUser.id;

  return withDatabaseOperation('reports', () =>
    getCachedReportsPageData(groupId, financialDateKey(new Date()), requestedScope, financial)
  );
}
