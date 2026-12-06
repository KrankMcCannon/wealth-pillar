import { pathWithoutReturnTo, withReturnTo } from '@/lib/navigation/return-to';

export const periodDetailSections = ['activity', 'comparison', 'snapshot'] as const;
export type PeriodDetailSection = (typeof periodDetailSections)[number];
export type PeriodDetailView = 'overview' | PeriodDetailSection;

export function isPeriodDetailSection(value: string): value is PeriodDetailSection {
  return periodDetailSections.some((section) => section === value);
}

/** Keep original category/cursor deep links working and preserve their cursor validation. */
export function periodDetailView(
  section: PeriodDetailSection | undefined,
  search: Readonly<Record<string, string | string[] | undefined>>
): PeriodDetailView {
  if (section) return section;
  return typeof search.category === 'string' || typeof search.cursor === 'string'
    ? 'activity'
    : 'overview';
}

export function buildPeriodDetailHref(
  periodId: string,
  view: PeriodDetailView,
  reportQuery: string,
  origin?: string,
  contribution?: { category: string; cursor?: string | null | undefined }
) {
  const base = `/reports/periods/${encodeURIComponent(periodId)}`;
  const path = view === 'overview' ? base : `${base}/${view}`;
  const href = pathWithoutReturnTo(path, reportQuery);
  const contextual = origin ? withReturnTo(href, origin) : href;
  if (!contribution) return contextual;
  const url = new URL(contextual, 'http://local.test');
  url.searchParams.set('category', contribution.category);
  if (contribution.cursor) url.searchParams.set('cursor', contribution.cursor);
  return `${url.pathname}${url.search}#budget-contributions`;
}
