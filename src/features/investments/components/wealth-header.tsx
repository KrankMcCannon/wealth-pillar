'use client';
import { useCurrency } from '@/providers/currency-provider';

import { TrendingDown, TrendingUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { stitchInvestments } from '@/styles/home-design-foundation';

interface WealthHeaderProps {
  totalValue: number | null;
  trendAmount?: number | null;
  trendPercentage?: number | null;
  marketDataUpdatedAt: string | null;
}

function formatMarketFreshness(value: string | null | undefined, locale: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function WealthHeader({
  totalValue,
  trendAmount = 0,
  trendPercentage = 0,
  marketDataUpdatedAt,
}: Readonly<WealthHeaderProps>) {
  const { format: formatCurrencyLocale } = useCurrency();

  const locale = useLocale();
  const t = useTranslations('Investments.PersonalTab');

  const hasReturn = totalValue != null && trendAmount != null && trendPercentage != null;
  const isPositive = (trendAmount ?? 0) > 0;
  const isFlat = trendAmount === 0;
  const TrendIcon = isPositive ? TrendingUp : TrendingDown;

  const totalFormatted =
    totalValue == null ? t('valuationUnavailable') : formatCurrencyLocale(totalValue, locale);
  const returnFormatted = formatCurrencyLocale(Math.abs(trendAmount ?? 0), locale);
  const percentLabel = new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 2,
  }).format(Math.abs(trendPercentage ?? 0) / 100);
  const returnWithPercent = t(
    isFlat ? 'unchangedReturn' : isPositive ? 'gainReturn' : 'lossReturn',
    { amount: returnFormatted, percent: percentLabel }
  );
  const freshness = formatMarketFreshness(marketDataUpdatedAt, locale);

  return (
    <section className={stitchInvestments.heroSection} aria-label={t('totalPortfolioValue')}>
      <div className={stitchInvestments.heroInner}>
        <div className={stitchInvestments.heroPrimaryColumn}>
          <span className={stitchInvestments.heroEyebrow}>{t('totalPortfolioValue')}</span>
          <div className={stitchInvestments.heroAmountRow}>
            <span
              className={
                totalValue == null ? 'text-lg text-muted-foreground' : stitchInvestments.heroAmount
              }
            >
              {totalFormatted}
            </span>
          </div>
        </div>

        <div className={stitchInvestments.heroReturnColumn}>
          <span className={stitchInvestments.heroEyebrow}>{t('totalReturn')}</span>
          <div className={stitchInvestments.heroReturnValueRow}>
            {hasReturn && !isFlat ? (
              <TrendIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            ) : null}
            <span
              className={!hasReturn ? 'text-muted-foreground' : stitchInvestments.heroReturnValue}
            >
              {hasReturn ? returnWithPercent : t('valuationUnavailable')}
            </span>
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {freshness
          ? t('marketDataFreshness', { date: freshness })
          : t('marketDataFreshnessUnknown')}
      </p>
    </section>
  );
}
