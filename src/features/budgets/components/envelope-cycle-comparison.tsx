'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { formatDateShort } from '@/lib/utils/date-utils';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import { stitchHome } from '@/styles/home-design-foundation';
import { useId } from 'react';
import type {
  BudgetCycleComparison,
  CycleWindow,
  SavedEnvelope,
} from '@/server/use-cases/budget-periods/frozen-budget-snapshot';

export function EnvelopeCycleComparison({
  comparison,
  previousHref,
  currentIsClosed = false,
}: {
  comparison: BudgetCycleComparison;
  previousHref?: string | undefined;
  currentIsClosed?: boolean;
}) {
  const titleId = useId();
  const t = useTranslations('Budgets.CycleComparison');
  const locale = useLocale();
  const { format } = useFormatCurrency();
  const date = (d: string) => `${formatDateShort(d, locale)} ${d.slice(0, 4)}`;
  const signed = (amount: number) => `${amount > 0 ? '+' : ''}${format(amount)}`;
  function column(window: CycleWindow, value: SavedEnvelope, previous: boolean) {
    return (
      <div className="min-w-0 rounded-lg bg-muted/40 p-3">
        <h3 className="text-sm font-semibold">
          {t(previous ? 'previous' : currentIsClosed ? 'closed' : 'active')}
        </h3>
        <p className="mb-1 text-xs text-muted-foreground">
          {date(window.start)} – {date(window.end)}
        </p>
        <div className="text-sm">{t('spent', { amount: format(value.spent) })}</div>
        <div className="text-sm text-muted-foreground">
          {t('limit', { amount: format(value.allocated) })}
        </div>
        {previous && previousHref ? (
          <Link prefetch={false} href={previousHref} className={stitchHome.viewAllLink}>
            {t('openPrevious')}
          </Link>
        ) : null}
      </div>
    );
  }
  return (
    <section className={stitchHome.briefingPanel} aria-labelledby={titleId}>
      <h2 id={titleId} className={stitchHome.scanSectionTitle}>
        {t('title')}
      </h2>
      {comparison.kind !== 'compared' ? (
        <p className="text-sm text-muted-foreground">{t(comparison.kind)}</p>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {column(comparison.data.current, comparison.data.currentEnvelope, false)}
            {column(comparison.data.previous, comparison.data.previousEnvelope, true)}
          </div>
          {comparison.data.currentEnvelope.name !== comparison.data.previousEnvelope.name ? (
            <p className="text-sm text-muted-foreground">
              {t('previousName', { name: comparison.data.previousEnvelope.name })}
            </p>
          ) : null}
          {comparison.data.categorySetChanged ? (
            <p className="text-sm text-muted-foreground">{t('categorySetChanged')}</p>
          ) : null}
          {comparison.data.differentLengths ? (
            <p className="text-sm text-muted-foreground">{t('differentLengths')}</p>
          ) : null}
          {!currentIsClosed ? (
            <p className="text-sm text-muted-foreground">{t('activeBasis')}</p>
          ) : null}
          {comparison.data.spendDelta !== null ? (
            <p className="text-sm">
              {t('spendDelta', { amount: signed(comparison.data.spendDelta) })}
            </p>
          ) : null}
          {comparison.data.limitDelta !== 0 ? (
            <p className="text-sm">
              {t('limitDelta', { amount: signed(comparison.data.limitDelta) })}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
