import type { ComponentProps } from 'react';
import { PeriodDetailPageData } from './period-detail-page-data';
import { periodDetailView } from '@/features/reports/utils/period-detail-navigation';

type Props = Omit<ComponentProps<typeof PeriodDetailPageData>, 'view'>;

export default async function PeriodDetailPage({ params, searchParams }: Props) {
  const resolved = await searchParams;
  return (
    <PeriodDetailPageData
      params={params}
      searchParams={searchParams}
      view={periodDetailView(undefined, resolved)}
    />
  );
}
