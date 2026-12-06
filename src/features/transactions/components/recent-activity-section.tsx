'use client';

import { Link } from '@/i18n/routing';
import { useLocale, useTranslations } from 'next-intl';
import { focusModalOpener } from '@/lib/navigation/focus-modal-opener';
import { Amount } from '@/components/ui/primitives/amount';
import { PlainListRow } from '@/components/ui/layout/plain-list-row';
import { formatDateSmart, toDateTime } from '@/lib/utils/date-utils';
import type { Transaction } from '@/lib/types';
import { stitchHome } from '@/styles/home-design-foundation';
import { transactionRowPresentation } from '../lib/transaction-row-presentation';

interface RecentActivitySectionProps {
  transactions: Transaction[];
  href: string;
  onEditTransaction: (transaction: Transaction) => void;
}

export function RecentActivitySection({
  transactions,
  href,
  onEditTransaction,
}: RecentActivitySectionProps) {
  const t = useTranslations('HomeContent');
  const locale = useLocale();
  const movement = useTranslations('Transactions.Table');

  return (
    <section aria-labelledby="home-recent-heading" className={stitchHome.overviewSection}>
      <div className={stitchHome.overviewHeader}>
        <h2 id="home-recent-heading" className={stitchHome.scanSectionTitle}>
          {t('recentActivityTitle')}
        </h2>
        <Link href={href} prefetch={false} className={stitchHome.overviewLink}>
          {t('recentActivityViewAll')}
        </Link>
      </div>

      {transactions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('recentActivityEmpty')}</p>
      ) : (
        <ul className={stitchHome.overviewList}>
          {transactions.map((tx) => {
            const txDate = toDateTime(tx.date);
            const dateLabel = txDate?.isValid
              ? formatDateSmart(txDate.toISODate() || '', locale)
              : undefined;
            const { isMemberTransfer, prefix, signedAmount, tone } = transactionRowPresentation(tx);
            const kind = tx.member_transfer_direction
              ? movement(`memberTransfer.${tx.member_transfer_direction}`)
              : movement(`movementType.${tx.type}`);
            const meta = [kind, dateLabel].filter(Boolean).join(' · ');
            return (
              <li key={tx.id}>
                <PlainListRow
                  title={isMemberTransfer ? movement('memberTransfer.title') : tx.description}
                  meta={meta}
                  onClick={
                    isMemberTransfer
                      ? undefined
                      : (event) => {
                          focusModalOpener(event.currentTarget);
                          onEditTransaction(tx);
                        }
                  }
                >
                  {prefix ? <span aria-hidden>{prefix}</span> : null}
                  <Amount type={tone} size="md" emphasis="strong">
                    {signedAmount}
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
