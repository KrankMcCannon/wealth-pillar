'use client';
import { ChartDataTable } from '@/components/ui/chart-data-table';
import { useCurrency } from '@/providers/currency-provider';

import { useState, useMemo, useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { stitchInvestments } from '@/styles/home-design-foundation';
import { investmentsStyles } from '@/features/investments/theme/investments-styles';
import {
  investmentChartColors,
  rechartsAnimationOff,
  rechartsSandboxInitialDimension,
  rechartsTooltipContentStyle,
  rechartsTooltipItemStyle,
} from './investment-chart-theme';
import { InvestmentChartContainer } from './investment-chart-container';

import {
  buildForecastSeries,
  forecastBounds,
  parseForecastInput,
  type ForecastField,
} from '../utils/forecast';

export function SandboxForecastTab() {
  const money = useCurrency();
  const locale = useLocale();
  return <ForecastEditor key={locale + ':' + money.currency} money={money} locale={locale} />;
}

function ForecastEditor({
  money,
  locale,
}: {
  money: ReturnType<typeof useCurrency>;
  locale: string;
}) {
  const { format: formatMoney, toBase, toDisplay, currency } = money;
  const t = useTranslations('Investments.SandboxTab');
  const common = useTranslations('Common');
  const titleId = useId();
  const chartSummaryId = useId();
  const [draft, setDraft] = useState<Record<ForecastField, string>>(() => ({
    amount: new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 2 }).format(
      toDisplay(1000)
    ),
    years: '10',
    rate: '',
  }));
  const [touched, setTouched] = useState<Partial<Record<ForecastField, boolean>>>({});
  const amount = parseForecastInput(draft.amount, 'amount', locale);
  const years = parseForecastInput(draft.years, 'years', locale);
  const rate = parseForecastInput(draft.rate, 'rate', locale);
  const baseAmount = amount.kind === 'value' ? toBase(amount.value) : null;
  const yearCount = years.kind === 'value' ? years.value : null;
  const rateValue = rate.kind === 'value' ? rate.value : null;
  const forecastData = useMemo(
    () =>
      baseAmount === null || yearCount === null || rateValue === null
        ? []
        : buildForecastSeries(baseAmount, yearCount, rateValue),
    [baseAmount, yearCount, rateValue]
  );
  const firstForecast = forecastData[0];
  const lastForecast = forecastData.at(-1);
  const chartSummary =
    firstForecast && lastForecast
      ? t('chartDataSummary', {
          startYear: firstForecast.year,
          endYear: lastForecast.year,
          value: formatMoney(lastForecast.amount, locale),
        })
      : null;

  const fields = [
    { field: 'amount', label: t('fields.initialAmount', { currency }), parsed: amount },
    { field: 'rate', label: t('fields.annualReturn'), parsed: rate },
    { field: 'years', label: t('fields.durationYears'), parsed: years },
  ] as const;

  return (
    <section
      role="region"
      aria-labelledby={titleId}
      aria-describedby={chartSummary ? chartSummaryId : undefined}
      className={stitchInvestments.chartCard}
    >
      <div className={stitchInvestments.chartCardHeader}>
        <h2 id={titleId} className={stitchInvestments.chartCardTitle}>
          {t('title')}
        </h2>
        <p className={stitchInvestments.chartCardDescription}>{t('description')}</p>
      </div>
      <div>
        <FieldGroup className={investmentsStyles.sandbox.fieldsWrap}>
          {fields.map(({ field, label, parsed }) => {
            const id = titleId + '-' + field;
            const bounds = forecastBounds[field];
            const invalid = touched[field] && parsed.kind !== 'value';
            return (
              <Field key={field}>
                <FieldLabel htmlFor={id}>{label}</FieldLabel>
                <Input
                  id={id}
                  type="text"
                  inputMode={field === 'years' ? 'numeric' : 'decimal'}
                  value={draft[field]}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraft((current) => ({ ...current, [field]: value }));
                  }}
                  onBlur={() => setTouched((current) => ({ ...current, [field]: true }))}
                  aria-invalid={invalid || undefined}
                  aria-describedby={id + '-hint'}
                  autoComplete="off"
                  className={investmentsStyles.sandbox.input}
                />
                <p
                  id={id + '-hint'}
                  className={invalid ? 'text-sm text-expense' : 'text-sm text-muted-foreground'}
                >
                  {t(invalid && parsed.kind !== 'range' ? 'invalidNumber' : 'numberBounds', {
                    min: bounds.min,
                    max: bounds.max,
                  })}
                </p>
              </Field>
            );
          })}
        </FieldGroup>

        <div className={investmentsStyles.sandbox.chartSection}>
          {!chartSummary ? (
            <div className="rounded-xl border border-border/30 bg-muted/35 p-4 text-sm leading-relaxed text-muted-foreground">
              {t('completeInputs')}
            </div>
          ) : (
            <>
              <p id={chartSummaryId} className="text-base font-medium">
                {chartSummary}
              </p>
              <InvestmentChartContainer
                className={investmentsStyles.charts.sandboxContainer}
                aria-hidden
              >
                <ResponsiveContainer
                  width="100%"
                  height="100%"
                  minWidth={0}
                  initialDimension={rechartsSandboxInitialDimension}
                >
                  <AreaChart
                    accessibilityLayer={false}
                    data={forecastData}
                    margin={{ top: 20, right: 10, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="colorForecast" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="5%"
                          stopColor={investmentChartColors.areaAccent}
                          stopOpacity={0.3}
                        />
                        <stop
                          offset="95%"
                          stopColor={investmentChartColors.areaAccent}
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
                      dataKey="year"
                      stroke={investmentChartColors.axis}
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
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
                        formatMoney(Number(value ?? 0) || 0, locale),
                        t('valueSeriesLabel'),
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="amount"
                      stroke={investmentChartColors.areaAccent}
                      strokeWidth={3}
                      fillOpacity={1}
                      fill="url(#colorForecast)"
                      activeDot={{ r: 6, strokeWidth: 0 }}
                      {...rechartsAnimationOff}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </InvestmentChartContainer>
              <ChartDataTable
                caption={t('title')}
                columns={[common('chartYear'), t('valueSeriesLabel')]}
                rows={forecastData}
                rowKey={(row) => row.year}
                label={(row) => row.year}
                value={(row) => formatMoney(row.amount, locale)}
              />
            </>
          )}
        </div>
      </div>
    </section>
  );
}
