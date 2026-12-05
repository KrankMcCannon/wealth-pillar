'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { formatDateShort } from '@/lib/utils/date-utils';
import type { BudgetContributionRow } from '@/server/use-cases/budgets/budget-contributions.logic';
import { stitchHome } from '@/styles/home-design-foundation';

export function BudgetContributionRows({
  rows,
  total,
  formatMoney,
  labelFor,
  nextHref,
  previousHref,
  isFloored,
  onEdit,
}: {
  rows: BudgetContributionRow[];
  total: number;
  formatMoney: (n: number) => string;
  labelFor: (category: string) => string;
  nextHref: string | null;
  previousHref: string | null;
  isFloored: boolean;
  onEdit?: (id: string) => void;
}) {
  const t = useTranslations('Budgets.Detail.contributions');
  const locale = useLocale();
  return (
    <section className={stitchHome.scanSection} aria-labelledby="budget-contributions">
      <h2 className={stitchHome.scanSectionTitle} id="budget-contributions">
        {t('heading')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('net', { amount: formatMoney(total) })}</p>
      {isFloored ? <p className="text-sm text-muted-foreground">{t('floor')}</p> : null}
      {rows.length ? (
        <ul className={stitchHome.plainList}>
          {rows.map((entry, index) => {
            const categoryLabel = labelFor(entry.category);
            const content = (
              <>
                <span className="flex min-w-0 flex-col">
                  <span className={stitchHome.plainRowTitle}>
                    {entry.description ?? categoryLabel}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {formatDateShort(entry.date, locale)} ·{' '}
                    {entry.description ? categoryLabel + ' · ' : ''}
                    {entry.kind === 'split_transfer'
                      ? t('split')
                      : entry.kind === 'savings_transfer'
                        ? t('savings')
                        : entry.amount > 0
                          ? t('signedExpense')
                          : t('signedCredit')}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">
                  {entry.amount > 0 ? '+' : ''}
                  {formatMoney(entry.amount)}
                </span>
              </>
            );
            return (
              <li key={index}>
                {onEdit && entry.editTargetId ? (
                  <button
                    type="button"
                    className={stitchHome.plainRow + ' w-full text-left'}
                    onClick={() => onEdit(entry.editTargetId!)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className={stitchHome.plainRow}>{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : nextHref ? null : (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      )}
      <nav className="flex flex-wrap gap-4" aria-label={t('heading')}>
        {previousHref ? (
          <Link className={stitchHome.viewAllLink} href={previousHref}>
            {t('previous')}
          </Link>
        ) : null}
        {nextHref ? (
          <Link className={stitchHome.viewAllLink} href={nextHref}>
            {t('next')}
          </Link>
        ) : null}
      </nav>
    </section>
  );
}
