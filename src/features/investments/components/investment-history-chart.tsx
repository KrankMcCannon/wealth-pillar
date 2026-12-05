'use client';
import { ChartDataTable } from '@/components/ui/chart-data-table';
import { useCurrency } from '@/providers/currency-provider';

import { useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { stitchInvestments } from '@/styles/home-design-foundation';
import { investmentsStyles } from '@/features/investments/theme/investments-styles';
import {
  investmentChartColors,
  rechartsAnimationOff,
  rechartsInitialDimension,
  rechartsTooltipContentStyle,
  rechartsTooltipItemStyle,
} from './investment-chart-theme';
import { formatHistoryAxisDate, formatLocaleMediumDate } from './chart-format-utils';
import { InvestmentChartContainer } from './investment-chart-container';

interface InvestmentHistoryChartProps {
  data: { date: string; value: number }[];
}

export function InvestmentHistoryChart({ data }: Readonly<InvestmentHistoryChartProps>) {
  const { format: formatMoney } = useCurrency();
  const t = useTranslations('Investments.HistoryChart');
  const locale = useLocale();
  const common = useTranslations('Common');
  const titleId = useId();
  const summaryId = useId();
  const hasData = data && data.length > 0;
  const firstPoint = hasData ? data[0] : undefined;
  const lastPoint = hasData ? data[data.length - 1] : undefined;
  const srSummary =
    hasData && firstPoint && lastPoint
      ? t('dataSummary', {
          count: data.length,
          from: formatLocaleMediumDate(firstPoint.date, locale),
          to: formatLocaleMediumDate(lastPoint.date, locale),
          value: formatMoney(lastPoint.value, locale),
        })
      : null;

  return (
    <section
      role="region"
      aria-labelledby={titleId}
      aria-describedby={srSummary ? summaryId : undefined}
      className={stitchInvestments.chartCard}
    >
      <div className={stitchInvestments.chartCardHeader}>
        <h2 id={titleId} className={stitchInvestments.chartCardTitle}>
          {t('title')}
        </h2>
      </div>
      <div className={stitchInvestments.chartCardContent}>
        {srSummary ? (
          <p id={summaryId} className="sr-only">
            {srSummary}
          </p>
        ) : null}
        {hasData ? (
          <>
            <InvestmentChartContainer className={investmentsStyles.charts.container} aria-hidden>
              <ResponsiveContainer
                width="100%"
                height="100%"
                minWidth={0}
                initialDimension={rechartsInitialDimension}
              >
                <AreaChart
                  accessibilityLayer={false}
                  data={data}
                  margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="colorHistory" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="5%"
                        stopColor={investmentChartColors.linePrimary}
                        stopOpacity={0.3}
                      />
                      <stop
                        offset="95%"
                        stopColor={investmentChartColors.linePrimary}
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={investmentChartColors.grid}
                  />
                  <XAxis
                    dataKey="date"
                    stroke={investmentChartColors.axis}
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val) => formatHistoryAxisDate(val)}
                    minTickGap={30}
                    dy={10}
                  />
                  <YAxis
                    stroke={investmentChartColors.axis}
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value) => {
                      const n = Number(value);
                      if (!Number.isFinite(n)) return '';
                      return formatMoney(n, locale, {
                        notation: 'compact',
                        maximumFractionDigits: 1,
                      });
                    }}
                    width={60}
                  />
                  <Tooltip
                    contentStyle={rechartsTooltipContentStyle()}
                    itemStyle={rechartsTooltipItemStyle}
                    formatter={(value) => [
                      formatMoney(Number(value) || 0, locale),
                      t('valueSeriesLabel'),
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke={investmentChartColors.linePrimary}
                    strokeWidth={3}
                    fillOpacity={1}
                    fill="url(#colorHistory)"
                    activeDot={{ r: 6, strokeWidth: 0 }}
                    {...rechartsAnimationOff}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </InvestmentChartContainer>
            <ChartDataTable
              caption={t('title')}
              columns={[common('chartDate'), t('valueSeriesLabel')]}
              rows={data}
              rowKey={(row, i) => row.date + i}
              label={(row) => formatLocaleMediumDate(row.date, locale)}
              value={(row) => formatMoney(row.value, locale)}
            />
          </>
        ) : (
          <div className={investmentsStyles.charts.fallback}>{t('fallback')}</div>
        )}
      </div>
    </section>
  );
}
