'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Amount } from '@/components/ui/primitives/amount';
import { BudgetProgressBar } from '@/features/budgets/components/budget-progress-bar';
import { formatDateShort } from '@/lib/utils/date-utils';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { stitchBudgets, stitchHome } from '@/styles/home-design-foundation';
import type { HomeBudgetRow } from '@/server/use-cases/pages/home-budget-briefing';

interface Props {
  rows: HomeBudgetRow[];
  allHref: string;
  showOwners: boolean;
  detailHref: (id: string) => string;
}

export function BudgetSection({ rows, allHref, showOwners, detailHref }: Props) {
  const t = useTranslations('HomeContent');
  const tBudget = useTranslations('Budgets.HomeSection');
  const locale = useLocale();
  return (
    <section aria-labelledby="home-budget-heading" className={stitchHome.overviewSection}>
      <div className={stitchHome.overviewHeader}>
        <h2 id="home-budget-heading" className={stitchHome.scanSectionTitle}>
          {t('budgetTitle')}
        </h2>
        <Link href={allHref} prefetch={false} className={stitchHome.overviewLink}>
          {t('budgetViewAll')}
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('budgetEmpty')}</p>
      ) : (
        <ul className={stitchHome.overviewList}>
          {rows.map(({ id, description, ownerName, remaining, percentage, periodEnd }) => (
            <li key={id}>
              <Link
                href={detailHref(id)}
                prefetch={false}
                className={cn(
                  stitchHome.plainRow,
                  'flex-col items-stretch gap-1.5 py-2 focus-visible:rounded-md'
                )}
              >
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0">
                    <span className="block [overflow-wrap:anywhere] text-base font-semibold">
                      {description}
                    </span>
                    {showOwners && ownerName ? (
                      <span className={stitchHome.plainRowMeta}>{ownerName}</span>
                    ) : null}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t(remaining < 0 ? 'budgetOverLabel' : 'budgetLeft')}{' '}
                    <Amount
                      type={remaining < 0 ? 'expense' : 'balance'}
                      size="sm"
                      emphasis="strong"
                    >
                      {remaining}
                    </Amount>
                  </span>
                </span>
                <BudgetProgressBar
                  percent={percentage}
                  label={tBudget('progressAria', {
                    name: description,
                    percent: Math.round(percentage),
                  })}
                  fillClassName={
                    remaining < 0
                      ? stitchBudgets.progressFillOver
                      : stitchBudgets.progressFillPrimary
                  }
                />
                {periodEnd ? (
                  <span className={stitchHome.plainRowMeta}>
                    {t('budgetEnds', { date: formatDateShort(periodEnd, locale) })}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
