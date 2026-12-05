'use client';

import { useLocale, useTranslations } from 'next-intl';
import { HomeDashboardMain } from '@/components/layout';
import { usePageHeader } from '@/hooks/use-page-header';
import { Link } from '@/i18n/routing';
import { formatDateShort } from '@/lib/utils/date-utils';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import { stitchHome, stitchReports } from '@/styles/home-design-foundation';
import type { getReserveContributions } from '@/server/use-cases/pages/reserve-contributions-page.use-case';

export function ReserveContributionsView({
  title,
  startDate,
  endDate,
  result,
  back,
  first,
  next,
}: {
  title: string;
  startDate: string;
  endDate: string;
  result: NonNullable<Awaited<ReturnType<typeof getReserveContributions>>>;
  back: string;
  first: string | null;
  next: string | null;
}) {
  const locale = useLocale();
  const t = useTranslations('ReserveContributions');
  const { format: formatMoney } = useFormatCurrency();
  usePageHeader({ title, backHref: back });
  return (
    <HomeDashboardMain id="main-reserve-contributions" className="pt-2">
      <div className={stitchReports.sectionStack}>
        <section className={stitchHome.scanSection}>
          <h1 className={stitchHome.scanSectionTitle}>{title}</h1>
          <p className="text-sm text-muted-foreground">
            {formatDateShort(startDate, locale)} – {formatDateShort(endDate, locale)}
          </p>
          <p className="text-sm text-muted-foreground">{t('basis')}</p>
          {result.total === null ? (
            <p className={stitchReports.incompleteNotice} role="status">
              {t('unavailable')}
            </p>
          ) : (
            <dl className="grid gap-2">
              <div>
                <dt>{t('net')}</dt>
                <dd className="font-semibold tabular-nums">{formatMoney(result.total.net)}</dd>
              </div>
              <div>
                <dt>{t('deposit')}</dt>
                <dd className="tabular-nums">{formatMoney(result.total.deposits)}</dd>
              </div>
              <div>
                <dt>{t('withdrawal')}</dt>
                <dd className="tabular-nums">{formatMoney(result.total.withdrawals)}</dd>
              </div>
            </dl>
          )}
        </section>
        {result.rows.length ? (
          <ul className={stitchHome.plainList}>
            {result.rows.map((row, index) => (
              <li key={index} className={stitchHome.plainRow}>
                <span>
                  {formatDateShort(row.date, locale)} ·{' '}
                  {t(row.value > 0 ? 'deposit' : 'withdrawal')}
                </span>
                <span className="tabular-nums">
                  {row.value > 0 ? '+' : ''}
                  {formatMoney(row.value)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('empty')}</p>
        )}
        <nav className="flex flex-wrap gap-4" aria-label={t('pages')}>
          {first && (
            <Link className="py-3" href={first}>
              {t('first')}
            </Link>
          )}
          {next && (
            <Link className="py-3" href={next}>
              {t('next')}
            </Link>
          )}
        </nav>
      </div>
    </HomeDashboardMain>
  );
}
