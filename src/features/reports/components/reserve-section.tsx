'use client';

import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { stitchHome, stitchReports } from '@/styles/home-design-foundation';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import type { NetSavingsResult } from '@/server/ledger';

interface ReserveSectionProps {
  savings: NetSavingsResult;
  movementsHref: string;
}

export function ReserveSection({ savings, movementsHref }: ReserveSectionProps) {
  const t = useTranslations('Reports.Reserve');
  const { format: formatMoney } = useFormatCurrency();
  const empty = savings.count === 0;
  const netLabel = t(
    savings.net === 0 ? 'netUnchanged' : savings.net > 0 ? 'netDeposited' : 'netWithdrawn',
    { amount: formatMoney(Math.abs(savings.net)) }
  );

  return (
    <section aria-labelledby="reports-reserve-heading" className={stitchHome.scanSection}>
      <h3 id="reports-reserve-heading" className={stitchHome.scanSectionTitle}>
        {t('title')}
      </h3>
      {!empty && <p className="text-base font-semibold tabular-nums text-foreground">{netLabel}</p>}
      {empty ? (
        <div className={`${stitchReports.emptyWell} flex flex-col items-center gap-2`}>
          <p>{t('empty')}</p>
          <Link href="/transactions" className={stitchHome.viewAllLink}>
            {t('addTransfer')}
          </Link>
        </div>
      ) : (
        <>
          <p className={stitchReports.kpiPair}>
            {t('savingsMeta', {
              deposits: formatMoney(savings.deposits),
              withdrawals: formatMoney(savings.withdrawals),
            })}
          </p>
          <div className={stitchReports.periodActionGroup}>
            <Link
              href={movementsHref}
              className={stitchReports.periodActionRow}
              aria-label={t('viewMovesAria', { count: savings.count })}
            >
              <span>{t('viewMoves', { count: savings.count })}</span>
              <ChevronRight className={stitchReports.rankingChevron} aria-hidden />
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
