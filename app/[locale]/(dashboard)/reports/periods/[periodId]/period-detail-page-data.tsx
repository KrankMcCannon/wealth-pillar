import { getTranslations } from 'next-intl/server';
import type { PeriodDetailView } from '@/features/reports/utils/period-detail-navigation';
import { resolvePageContext } from '@/lib/auth/page-auth';
import { getReportPeriodDetailPageData } from '@/server/use-cases/pages/report-period-detail-page.use-case';
import { resolveReportsPreset } from '@/features/reports/utils/reporting-window';
import type { ReportsScope } from '@/server/use-cases/pages/reports-page.use-case';
import PeriodDetailContent from './period-detail-content';

export async function PeriodDetailPageData({
  params,
  searchParams,
  view,
}: Readonly<{
  params: Promise<{ locale: string; periodId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  view: PeriodDetailView;
}>) {
  const [{ currentUser, groupId, groupUsers }, routeParams, sp] = await Promise.all([
    resolvePageContext(params),
    params,
    searchParams,
  ]);

  const preset = resolveReportsPreset(typeof sp.preset === 'string' ? sp.preset : undefined);
  const memberUserId = typeof sp.member === 'string' ? sp.member : undefined;
  const groupUserIds = groupUsers.map((user) => user.id);
  const backScope: ReportsScope =
    memberUserId && groupUserIds.includes(memberUserId) ? memberUserId : 'all';

  const pageDataPromise = getReportPeriodDetailPageData(
    groupId,
    routeParams.periodId,
    currentUser,
    {
      view,
      category: view === 'activity' && typeof sp.category === 'string' ? sp.category : undefined,
      cursor: view === 'activity' && typeof sp.cursor === 'string' ? sp.cursor : undefined,
    }
  ).catch(async (err) => {
    if (err instanceof Error && (err.message === 'NOT_FOUND' || 'digest' in err)) {
      throw err;
    }
    const t = await getTranslations('Errors');
    throw new Error(t('loadFailedReports'), { cause: err });
  });

  return (
    <PeriodDetailContent
      pageDataPromise={pageDataPromise}
      view={view}
      backPreset={preset}
      backCustomStart={typeof sp.customStart === 'string' ? sp.customStart : undefined}
      backCustomEnd={typeof sp.customEnd === 'string' ? sp.customEnd : undefined}
      backScope={backScope}
    />
  );
}
