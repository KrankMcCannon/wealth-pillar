'use client';

import { useLocale, useTranslations } from 'next-intl';
import { stitchHome, stitchReports } from '@/styles/home-design-foundation';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import { SplitBar } from './split-bar';

interface ReportsHeroProps {
  netFlow: number;
  income: number;
  expenses: number;
  /** Delta vs previous window; `null` = no data to compare. Ignored when `omitComparison`. */
  comparisonPercent?: number | null;
  comparisonLabel?: string;
  /** When true, no comparison row is shown (e.g. member drill-down). */
  omitComparison?: boolean;
}

export function ReportsHero({
  netFlow,
  income,
  expenses,
  comparisonPercent,
  comparisonLabel,
  omitComparison = false,
}: ReportsHeroProps) {
  const t = useTranslations('Reports.Hero');
  const { format: formatMoney } = useFormatCurrency();
  const locale = useLocale();
  const pct = comparisonPercent ?? null;

  const flowTotal = income + expenses;
  const incomeShare = flowTotal > 0 ? (income / flowTotal) * 100 : 0;

  return (
    <section aria-labelledby="reports-hero-heading" className={stitchHome.scanSection}>
      <div className={stitchHome.balanceSection}>
        <h2 id="reports-hero-heading" className={stitchHome.scanSectionTitle}>
          {t('netFlow')}
        </h2>
        <p className={stitchReports.heroNetAmount}>{formatMoney(netFlow)}</p>
        {flowTotal > 0 ? (
          <SplitBar
            leftPercent={incomeShare}
            leftClassName="bg-income"
            rightClassName="bg-expense"
            label={t('splitAria', { income: formatMoney(income), expense: formatMoney(expenses) })}
            valuetext={t('splitAria', {
              income: formatMoney(income),
              expense: formatMoney(expenses),
            })}
          />
        ) : null}
        <p className={stitchReports.kpiPair}>
          <span>
            {t('incomeThisPeriod')}{' '}
            <span className="tabular-nums text-income">{formatMoney(income)}</span>
          </span>
          {' · '}
          <span>
            {t('expenseThisPeriod')}{' '}
            <span className="tabular-nums text-expense">{formatMoney(expenses)}</span>
          </span>
        </p>
        {!omitComparison && pct !== null ? (
          <p className={stitchReports.trendRow}>
            {t(pct === 0 ? 'netUnchanged' : pct > 0 ? 'netIncrease' : 'netDecrease', {
              percent: new Intl.NumberFormat(locale, {
                style: 'percent',
                maximumFractionDigits: 2,
              }).format(Math.abs(pct) / 100),
            })}{' '}
            {comparisonLabel}
          </p>
        ) : null}
        {!omitComparison && pct === null ? (
          <p className="mt-1 text-sm text-muted-foreground">{t('noComparison')}</p>
        ) : null}
      </div>
    </section>
  );
}
