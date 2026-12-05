'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { stitchHome } from '@/styles/home-design-foundation';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import type {
  ReportSpendingDriver,
  ReportsComparison,
} from '@/server/use-cases/reports/report.logic';

export function ReportSpendingChanges({
  comparison,
  href,
}: {
  comparison: ReportsComparison;
  href: (driver: ReportSpendingDriver, side: 'current' | 'previous') => string;
}) {
  const t = useTranslations('Reports.Changes');
  const { format } = useFormatCurrency();
  const signed = (amount: number) => `${amount > 0 ? '+' : ''}${format(amount)}`;
  return (
    <section className={stitchHome.briefingPanel} aria-labelledby="reports-changes-heading">
      <h2 className={stitchHome.scanSectionTitle} id="reports-changes-heading">
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t('expenseComparison', {
          current: format(comparison.currentExpenses),
          previous: format(comparison.previousExpenses),
        })}
      </p>
      <p className="text-sm font-semibold tabular-nums">
        {t('expenseDelta', { delta: signed(comparison.expenseDelta) })}
      </p>
      <p className="text-sm text-muted-foreground">
        {t('netDelta', { delta: signed(comparison.netDelta) })}
      </p>
      {comparison.drivers.length ? (
        <ul className="divide-y divide-border/60">
          {comparison.drivers.map((row) => (
            <li key={row.id} className="py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="font-medium break-words">{row.name}</span>
                <span className="font-semibold tabular-nums">{signed(row.delta)}</span>
              </div>
              <div className="flex flex-wrap gap-x-4 text-sm">
                {(['previous', 'current'] as const).map((side) => {
                  const value = t(side, { amount: format(row[side]) });
                  return row[side] > 0 ? (
                    <Link
                      key={side}
                      href={href(row, side)}
                      prefetch={false}
                      className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 focus-visible:outline-ring"
                      aria-label={`${row.name}: ${value}`}
                    >
                      {value}
                    </Link>
                  ) : (
                    <span
                      key={side}
                      className="inline-flex min-h-11 items-center text-muted-foreground"
                    >
                      {value}
                    </span>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('unchanged')}</p>
      )}
      {comparison.otherExpenseDelta !== 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('otherDelta', { delta: signed(comparison.otherExpenseDelta) })}
        </p>
      ) : null}
    </section>
  );
}
