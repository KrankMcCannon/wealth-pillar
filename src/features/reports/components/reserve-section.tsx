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
      <h2 id="reports-reserve-heading" className={stitchHome.scanSectionTitle}>
        {t('title')}
      </h2>
      {!empty && <p className="text-base font-semibold tabular-nums text-foreground">{netLabel}</p>}
      {empty ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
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
