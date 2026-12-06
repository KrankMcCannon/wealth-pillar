import { ReportsPageData } from './reports-page-data';

export default function ReportsPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  return <ReportsPageData params={params} searchParams={searchParams} />;
}
