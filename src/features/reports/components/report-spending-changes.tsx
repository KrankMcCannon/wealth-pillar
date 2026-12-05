'use client';

import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { stitchHome } from '@/styles/home-design-foundation';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import type {
  ReportSpendingDriver,
  ReportsComparison,
} from '@/server/use-cases/reports/report.logic';

const sides = ['current', 'previous'] as const;
type Side = (typeof sides)[number];

export function ReportSpendingChanges({
  comparison,
  periods,
  basis,
  limitation,
  href,
}: {
  comparison: ReportsComparison;
  periods: Record<Side, string>;
  basis?: string | undefined;
  limitation?: string | undefined;
  href: (driver: ReportSpendingDriver, side: Side) => string;
}) {
  const titleId = useId();
  const t = useTranslations('Reports.Changes');
  const { format } = useFormatCurrency();
  const amount = (value: number) => format(Math.abs(value));
  const direction = (value: number) => (value > 0 ? 'up' : value < 0 ? 'down' : 'same');

  return (
    <section className={stitchHome.briefingPanel} aria-labelledby={titleId}>
      <h2 className={stitchHome.scanSectionTitle} id={titleId}>
        {t('title')}
      </h2>
      {basis ? <p className="text-sm text-muted-foreground">{basis}</p> : null}
      <p className="text-lg font-semibold tabular-nums text-foreground">
        {t(`spending.${direction(comparison.expenseDelta)}`, {
          amount: amount(comparison.expenseDelta),
        })}
      </p>
      <dl className="grid gap-3 min-[360px]:grid-cols-2">
        {sides.map((side) => (
          <div key={side} className="min-w-0">
            <dt className="text-sm text-muted-foreground">
              <span className="block font-medium text-foreground">{t(`period.${side}`)}</span>
              <span className="block break-words">{periods[side]}</span>
            </dt>
            <dd className="mt-1 break-words font-semibold tabular-nums text-foreground">
              {amount(
                side === 'current' ? comparison.currentExpenses : comparison.previousExpenses
              )}
            </dd>
          </div>
        ))}
      </dl>
      {limitation ? <p className="text-sm text-muted-foreground">{limitation}</p> : null}
      <p className="border-t border-border/60 pt-3 text-sm text-muted-foreground">
        {t(`net.${direction(comparison.netDelta)}`, { amount: amount(comparison.netDelta) })}
      </p>
      {comparison.drivers.length ? (
        <div className="mt-2">
          <h3 className="text-base font-semibold">{t('driverTitle')}</h3>
          <ul className="divide-y divide-border/60">
            {comparison.drivers.map((row) => (
              <li key={row.id} className="py-2">
                <h4 className="break-words font-medium">{row.name}</h4>
                <p className="text-sm font-semibold tabular-nums text-foreground">
                  {t(`spending.${direction(row.delta)}`, { amount: amount(row.delta) })}
                </p>
                <dl className="mt-1 grid grid-cols-2 gap-3 text-sm">
                  {sides.map((side) => (
                    <div className="min-w-0" key={side}>
                      <dt className="text-muted-foreground">{t(`period.${side}`)}</dt>
                      <dd className="min-h-11 break-words tabular-nums text-foreground">
                        {row[side] > 0 ? (
                          <Link
                            href={href(row, side)}
                            prefetch={false}
                            className="inline-flex min-h-11 min-w-11 max-w-full items-center gap-1 rounded-sm text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            aria-label={t('detailLink', {
                              category: row.name,
                              range: periods[side],
                              amount: amount(row[side]),
                            })}
                          >
                            <span className="min-w-0 break-words">{amount(row[side])}</span>
                            <ChevronRight size={14} className="shrink-0" aria-hidden />
                          </Link>
                        ) : (
                          <span className="inline-flex min-h-11 items-center">
                            {amount(row[side])}
                          </span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('unchanged')}</p>
      )}
      {comparison.otherExpenseDelta !== 0 ? (
        <p className="text-sm text-muted-foreground">
          {t(`other.${direction(comparison.otherExpenseDelta)}`, {
            amount: amount(comparison.otherExpenseDelta),
          })}
        </p>
      ) : null}
    </section>
  );
}
