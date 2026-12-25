import { navigation } from 'next/cache';
import { redirect, unstable_rethrow as rethrowNextError } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { resolvePageContext } from '@/lib/auth/page-auth';
import {
  getReportsPageDataUseCase,
  type ReportsPageParams,
  type ReportsView,
} from '@/server/use-cases/pages/reports-page.use-case';
import ReportsContent from './reports-content';
import { buildReportsSearchQuery } from '@/features/reports/utils/reports-transactions-href';
import {
  isValidReportsRange,
  resolveReportsPreset,
} from '@/features/reports/utils/reporting-window';

function parseReportsParams(
  searchParams: Record<string, string | string[] | undefined>
): ReportsPageParams {
  const presetRaw = typeof searchParams.preset === 'string' ? searchParams.preset : undefined;
  const preset = resolveReportsPreset(presetRaw);

  const start = typeof searchParams.customStart === 'string' ? searchParams.customStart : undefined;
  const end = typeof searchParams.customEnd === 'string' ? searchParams.customEnd : undefined;
  const validCustom = start && end && isValidReportsRange({ start, end });
  return {
    preset: preset === 'custom' && !validCustom ? resolveReportsPreset() : preset,
    customStart: validCustom ? start : undefined,
    customEnd: validCustom ? end : undefined,
    memberUserId: typeof searchParams.member === 'string' ? searchParams.member : undefined,
  };
}

export async function ReportsPageData({
  params,
  searchParams,
  view = 'overview',
}: Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  view?: ReportsView;
}>) {
  // A speculative route request must not execute a financial projection.
  await navigation();
  const [{ currentUser, groupUsers, groupId }, sp] = await Promise.all([
    resolvePageContext(params),
    searchParams,
  ]);

  const groupUserIds = groupUsers.map((u) => u.id);
  const reportParams = parseReportsParams(sp);
  // Older shared URLs opened an inline disclosure. Preserve that intent.
  if (view === 'overview' && sp.periods === 'open') {
    const query = buildReportsSearchQuery({
      preset: reportParams.preset ?? resolveReportsPreset(),
      customRange:
        reportParams.customStart && reportParams.customEnd
          ? { start: reportParams.customStart, end: reportParams.customEnd }
          : null,
      scope: reportParams.memberUserId ?? 'all',
    });
    redirect(`/${(await params).locale}/reports/cycles?${query}`);
  }

  const reportsBundlePromise = (async () => {
    try {
      return await getReportsPageDataUseCase(groupId, groupUserIds, currentUser, {
        ...reportParams,
        view,
      });
    } catch (err) {
      rethrowNextError(err);
      const t = await getTranslations('Errors');
      throw new Error(t('loadFailedReports'), { cause: err });
    }
  })();

  return (
    <ReportsContent
      view={view}
      currentUser={currentUser}
      groupUsers={groupUsers}
      reportsBundlePromise={reportsBundlePromise}
      initialPreset={reportParams.preset ?? resolveReportsPreset()}
      initialCustomStart={reportParams.customStart}
      initialCustomEnd={reportParams.customEnd}
    />
  );
}
