'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { focusModalOpener } from '@/lib/navigation/focus-modal-opener';
import { Amount } from '@/components/ui/primitives/amount';
import { PlainListRow } from '@/components/ui/layout/plain-list-row';
import type { DecoratedRecurringSeries } from '@/lib/recurring/recurring-view';
import type { RecurringTransactionSeries } from '@/lib/types';
import { stitchHome } from '@/styles/home-design-foundation';

interface HomeUpcomingSectionProps {
  upcoming: DecoratedRecurringSeries[];
  href: string;
  onEditRecurringSeries: (series: RecurringTransactionSeries) => void;
}

export function HomeUpcomingSection({
  upcoming,
  href,
  onEditRecurringSeries,
}: HomeUpcomingSectionProps) {
  const t = useTranslations('HomeContent');
  const tSeries = useTranslations('Recurring.SeriesCard');

  return (
    <section aria-labelledby="home-upcoming-heading" className={stitchHome.overviewSection}>
      <div className={stitchHome.overviewHeader}>
        <h2 id="home-upcoming-heading" className={stitchHome.scanSectionTitle}>
          {t('upcomingTitle')}
        </h2>
        <Link href={href} prefetch={false} className={stitchHome.overviewLink}>
          {t('upcomingViewAll')}
        </Link>
      </div>

      {upcoming.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('upcomingEmpty')}</p>
      ) : (
        <ul className={stitchHome.overviewList}>
          {upcoming.map((item) => {
            const when =
              item.daysUntilDue < 0
                ? tSeries('due.daysAgo', { count: Math.abs(item.daysUntilDue) })
                : item.daysUntilDue === 0
                  ? tSeries('due.today')
                  : item.daysUntilDue === 1
                    ? tSeries('due.tomorrow')
                    : tSeries('due.inDays', { count: item.daysUntilDue });
            return (
              <li key={item.id}>
                <PlainListRow
                  title={item.description}
                  meta={item.type === 'transfer' ? t('upcomingTransfer', { when }) : when}
                  onClick={(event) => {
                    focusModalOpener(event.currentTarget);
                    onEditRecurringSeries(item);
                  }}
                >
                  {item.type === 'transfer' ? (
                    <span aria-hidden>↔</span>
                  ) : item.type === 'income' && item.amount > 0 ? (
                    <span aria-hidden>+</span>
                  ) : null}
                  <Amount
                    type={item.type === 'transfer' ? 'neutral' : item.type}
                    size="md"
                    emphasis="strong"
                  >
                    {item.type === 'expense' ? -Math.abs(item.amount) : Math.abs(item.amount)}
                  </Amount>
                </PlainListRow>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
