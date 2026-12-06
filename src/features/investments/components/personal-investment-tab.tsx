'use client';

import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import type {
  InvestmentListItem,
  PortfolioSummary,
} from '@/server/use-cases/investments/investment.types';
import { stitchReports } from '@/styles/home-design-foundation';
import { InvestmentsScreenList } from './investments-screen-list';
import { WealthHeader } from './wealth-header';

export type Investment = InvestmentListItem;

export function PersonalInvestmentTab({
  summary,
  marketDataUpdatedAt,
  holdings,
  analysisHref,
}: Readonly<{
  summary: PortfolioSummary;
  marketDataUpdatedAt: string | null;
  holdings: InvestmentListItem[];
  analysisHref: string;
}>) {
  const t = useTranslations('Investments.PersonalTab');
  const analysisLink = (
    <Link
      href={analysisHref}
      prefetch={false}
      id="benchmark-chart"
      className={`${stitchReports.periodActionRow} scroll-mt-24`}
    >
      <span>{t('analyticsTitle')}</span>
      <ChevronRight className="size-4 shrink-0" aria-hidden />
    </Link>
  );
  return (
    <>
      {holdings.length > 0 ? (
        <WealthHeader
          totalValue={summary.totalCurrentValue}
          trendAmount={summary.totalReturn}
          trendPercentage={summary.totalReturnPercent}
          marketDataUpdatedAt={marketDataUpdatedAt}
        />
      ) : null}
      {holdings.length > 0 ? analysisLink : null}
      <InvestmentsScreenList holdings={holdings} />
      {holdings.length === 0 ? analysisLink : null}
    </>
  );
}
