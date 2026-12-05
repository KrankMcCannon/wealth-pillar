'use client';

import { useTranslations } from 'next-intl';
import { stitchHome, stitchReports } from '@/styles/home-design-foundation';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';

interface ReportsHeroProps {
  netFlow: number;
  income: number;
  expenses: number;
}

export function ReportsHero({ netFlow, income, expenses }: ReportsHeroProps) {
  const t = useTranslations('Reports.Hero');
  const { format: formatMoney } = useFormatCurrency();
  const flows = [
    { label: 'incomeThisPeriod', value: income, tone: 'text-income' },
    { label: 'expenseThisPeriod', value: -expenses, tone: 'text-expense' },
  ] as const;

  return (
    <section aria-labelledby="reports-hero-heading" className={stitchHome.scanSection}>
      <div className={stitchHome.balanceSection}>
        <h2 id="reports-hero-heading" className={stitchHome.scanSectionTitle}>
          {t('netFlow')}
        </h2>
        <p className={stitchReports.heroNetAmount}>{formatMoney(netFlow)}</p>
        <dl className="mt-2 grid gap-2 min-[350px]:grid-cols-2">
          {flows.map(({ label, value, tone }) => (
            <div key={label} className="min-w-0 rounded-lg bg-muted/50 px-3 py-2">
              <dt className="text-sm text-muted-foreground">{t(label)}</dt>
              <dd
                className={`break-words font-semibold tabular-nums ${value === 0 ? 'text-foreground' : tone}`}
              >
                {value > 0 ? '+' : ''}
                {formatMoney(value || 0)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
