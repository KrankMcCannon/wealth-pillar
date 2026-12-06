import { notFound } from 'next/navigation';
import { PeriodDetailPageData } from '../period-detail-page-data';
import { isPeriodDetailSection } from '@/features/reports/utils/period-detail-navigation';

type Props = Readonly<{
  params: Promise<{ locale: string; periodId: string; section: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export default async function ReportPeriodSection({ params, searchParams }: Props) {
  const { section } = await params;
  if (!isPeriodDetailSection(section)) notFound();
  return <PeriodDetailPageData params={params} searchParams={searchParams} view={section} />;
}
