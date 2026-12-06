'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { usePathname, useRouter } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import type { AssetAllocationSlice } from '@/server/use-cases/investments/investment.use-cases';
import { buildAllocationChartData } from '@/features/investments/utils/allocation-chart-data';
import { stitchInvestments } from '@/styles/home-design-foundation';
import { investmentsStyles } from '@/features/investments/theme/investments-styles';

function ChartSlotFallback() {
  return (
    <div className={stitchInvestments.chartCard}>
      <div className={investmentsStyles.charts.fallback} aria-busy="true" />
    </div>
  );
}

const AssetAllocationCard = dynamic(
  () => import('./asset-allocation-card').then((m) => m.AssetAllocationCard),
  { ssr: false, loading: ChartSlotFallback }
);
const InvestmentHistoryChart = dynamic(
  () => import('./investment-history-chart').then((m) => m.InvestmentHistoryChart),
  { ssr: false, loading: ChartSlotFallback }
);
const BenchmarkChart = dynamic(() => import('./benchmark-chart').then((m) => m.BenchmarkChart), {
  ssr: false,
  loading: ChartSlotFallback,
});

interface InvestmentAnalysisViewProps {
  investedAllocation: AssetAllocationSlice[];
  marketValueAllocation: AssetAllocationSlice[] | null;
  portfolioHistory: { date: string; value: number }[];
  indexData?:
    | Array<{
        datetime?: string | undefined;
        time?: string | undefined;
        date?: string | undefined;
        close: string | number;
      }>
    | undefined;
  currentIndex?: string | undefined;
}

export function InvestmentAnalysisView({
  investedAllocation,
  marketValueAllocation,
  portfolioHistory,
  indexData,
  currentIndex = 'IVV',
}: Readonly<InvestmentAnalysisViewProps>) {
  const benchmarkAnchorId = 'benchmark-chart';
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations('Investments.PersonalTab');

  const handleBenchmarkChange = (symbol: string) => {
    if (!symbol || symbol === currentIndex) return;
    const nextSymbol = symbol.toUpperCase();
    const params = new URLSearchParams(searchParams.toString());
    params.set('index', nextSymbol);
    const qs = params.toString();
    router.replace(`${pathname}?${qs}#${benchmarkAnchorId}`, { scroll: false });
  };

  const [investedView, setInvestedView] = useState(false);
  const showInvested = investedView || marketValueAllocation === null;
  const allocationData = buildAllocationChartData(
    (showInvested ? investedAllocation : marketValueAllocation) ?? [],
    t('fallback.others')
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {allocationData.length > 0 ? (
        <AssetAllocationCard
          data={allocationData}
          invested={showInvested}
          incomplete={marketValueAllocation === null}
          onToggle={() => setInvestedView((value) => !value)}
        />
      ) : null}
      <InvestmentHistoryChart data={portfolioHistory} />
      <BenchmarkChart
        indexData={indexData}
        currentIndex={currentIndex}
        onBenchmarkChange={handleBenchmarkChange}
        anchorId={benchmarkAnchorId}
      />
    </div>
  );
}
