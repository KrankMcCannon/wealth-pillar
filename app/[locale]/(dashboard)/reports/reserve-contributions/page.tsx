import { Suspense } from 'react';
import { ReportsSkeleton } from '@/components/ui/primitives/skeletons/reports-skeleton';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { requireUserAuth } from '@/lib/auth/page-auth';
import { parseReturnTo } from '@/lib/navigation/return-to';
import { getReserveContributions } from '@/server/use-cases/pages/reserve-contributions-page.use-case';
import { ReserveContributionsView } from './reserve-contributions-view';

type Props = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

async function Data({ params, searchParams }: Props) {
  const [{ currentUser }, query] = await Promise.all([requireUserAuth(params), searchParams]);
  const startDate = typeof query.startDate === 'string' ? query.startDate : '';
  const endDate = typeof query.endDate === 'string' ? query.endDate : '';
  const member = typeof query.member === 'string' ? query.member : undefined;
  const cursor = typeof query.cursor === 'string' ? query.cursor : undefined;
  if (Array.isArray(query.member) || Array.isArray(query.cursor)) notFound();
  const result = await getReserveContributions(currentUser, {
    startDate,
    endDate,
    ...(member ? { member } : {}),
    ...(cursor ? { cursor } : {}),
  });
  if (!result) notFound();

  const from =
    typeof query.from === 'string'
      ? parseReturnTo(new URLSearchParams({ from: query.from }))
      : undefined;
  // Do not turn the route into a generic client navigation trampoline.
  const back = from && /^\/reports(?:\?|$)/.test(from) ? from : '/reports';
  const base = new URLSearchParams({ startDate, endDate, from: back });
  if (member) base.set('member', member);
  const first = '/reports/reserve-contributions?' + base;
  if (result.next) base.set('cursor', result.next);
  const t = await getTranslations('ReserveContributions');
  return (
    <ReserveContributionsView
      title={t('title')}
      startDate={startDate}
      endDate={endDate}
      result={result}
      back={back}
      first={cursor ? first : null}
      next={result.next ? '/reports/reserve-contributions?' + base : null}
    />
  );
}

export default function ReserveContributionsPage(props: Props) {
  return (
    <Suspense fallback={<ReportsSkeleton />}>
      <Data {...props} />
    </Suspense>
  );
}
