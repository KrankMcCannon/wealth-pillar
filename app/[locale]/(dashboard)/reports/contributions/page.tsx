import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { requireUserAuth } from '@/lib/auth/page-auth';
import { parseReturnTo, withReturnTo } from '@/lib/navigation/return-to';
import {
  getReportContributionsPage,
  parseReportContributionRequest,
} from '@/server/use-cases/pages/report-contributions-page.use-case';
import { ReportsSkeleton } from '@/components/ui/primitives/skeletons/reports-skeleton';
import ReportContributionsContent from './report-contributions-content';

type Props = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

async function Data({ params, searchParams }: Props) {
  const [{ currentUser }, raw] = await Promise.all([requireUserAuth(params), searchParams]);
  const request = parseReportContributionRequest(raw);
  if (!request) notFound();
  const proposedBack = parseReturnTo({
    get: (name) => (typeof raw[name] === 'string' ? raw[name] : null),
  });
  const backHref =
    proposedBack && /^\/reports(?:\?|$)/.test(proposedBack) ? proposedBack : '/reports';
  const data = await getReportContributionsPage(currentUser, request).catch((error: unknown) => {
    if (error instanceof Error && error.message === 'NOT_FOUND') notFound();
    throw error;
  });
  const { after: _after, ...query } = request;
  const href = (after?: string) => {
    const next = new URLSearchParams(query);
    if (after) next.set('after', after);
    return withReturnTo(`/reports/contributions?${next.toString()}`, backHref);
  };
  return (
    <ReportContributionsContent
      data={data}
      backHref={backHref}
      dateRange={[request.startDate, request.endDate]}
      nextHref={data.next ? href(data.next) : null}
      firstHref={request.after ? href() : null}
    />
  );
}

export default function ReportContributionsPage(props: Props) {
  return (
    <Suspense fallback={<ReportsSkeleton />}>
      <Data {...props} />
    </Suspense>
  );
}
