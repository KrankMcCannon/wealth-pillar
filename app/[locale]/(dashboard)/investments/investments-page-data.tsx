import { getTranslations } from 'next-intl/server';
import { unstable_rethrow as rethrowNextError } from 'next/navigation';
import InvestmentsContent from './investments-content';
import { resolvePageContext } from '@/lib/auth/page-auth';
import {
  getInvestmentsPageData,
  type InvestmentPageView,
} from '@/server/use-cases/pages/investments-page.use-case';

export async function InvestmentsPageData({
  params,
  searchParams,
  view,
}: Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
  view: InvestmentPageView;
}>) {
  const [{ currentUser, groupUsers, groupId }, resolvedSearchParams] = await Promise.all([
    resolvePageContext(params),
    searchParams,
  ]);

  const groupUserIds = groupUsers.map((u) => u.id);
  const userScope =
    typeof resolvedSearchParams.user === 'string' ? resolvedSearchParams.user : 'all';
  const indexSymbol =
    typeof resolvedSearchParams.index === 'string' ? resolvedSearchParams.index : 'IVV';

  const pageDataPromise = getInvestmentsPageData(
    groupId,
    { user: userScope, index: indexSymbol, view },
    currentUser,
    groupUserIds
  ).catch(async (err) => {
    rethrowNextError(err);
    const t = await getTranslations('InvestmentsPage');
    throw new Error(t('loadError'), { cause: err });
  });

  return (
    <InvestmentsContent
      view={view}
      currentUser={currentUser}
      groupUsers={groupUsers}
      pageDataPromise={pageDataPromise}
    />
  );
}
