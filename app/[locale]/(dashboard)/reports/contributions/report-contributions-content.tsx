'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { HomeDashboardMain } from '@/components/layout';
import { usePageHeader } from '@/hooks/use-page-header';
import { Link } from '@/i18n/routing';
import { formatReportSpending } from '@/features/reports/utils/format-report-spending';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import { stitchHome, stitchReports } from '@/styles/home-design-foundation';
import type { getReportContributionsPage } from '@/server/use-cases/pages/report-contributions-page.use-case';

export default function ReportContributionsContent({
  data,
  backHref,
  dateRange,
  nextHref,
  firstHref,
}: Readonly<{
  data: Awaited<ReturnType<typeof getReportContributionsPage>>;
  backHref: string;
  dateRange: [string, string];
  nextHref: string | null;
  firstHref: string | null;
}>) {
  const t = useTranslations('ReportContributions');
  const formatter = useFormatter();
  const { format: formatMoney } = useFormatCurrency();
  const dateOptions = { day: 'numeric', month: 'short', year: 'numeric' } as const;
  const day = (value: string) => new Date(`${value}T12:00:00`);
  usePageHeader({ title: t('title'), showBack: true, backHref });
  return (
    <HomeDashboardMain id="main-report-contributions">
      <section className={stitchHome.scanSection} aria-labelledby="report-contribution-category">
        <h1 id="report-contribution-category" className={stitchHome.scanSectionTitle}>
          {data.categoryLabel}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t(data.perspective)} ·{' '}
          {formatter.dateTimeRange(day(dateRange[0]), day(dateRange[1]), dateOptions)}
        </p>
        <p className="text-sm text-muted-foreground">
          {t(data.perspective === 'personalScope' ? 'personalBasis' : 'groupBasis')}
        </p>
        {data.total === null ? (
          <p role="status" className={stitchReports.incompleteNotice}>
            {t('totalUnavailable')}
          </p>
        ) : (
          <dl>
            <dt className="text-sm text-muted-foreground">{t('total')}</dt>
            <dd className="font-display text-3xl font-semibold tabular-nums">
              {formatReportSpending(data.total, formatMoney)}
            </dd>
          </dl>
        )}
        {data.total !== null && <p className="text-xs text-muted-foreground">{t('liveView')}</p>}
      </section>
      {data.rows.length ? (
        <ul className={stitchHome.plainList}>
          {data.rows.map((row, index) => {
            const kind = t(
              row.kind === 'split_transfer'
                ? 'splitTransfer'
                : row.kind === 'expense'
                  ? row.amount < 0
                    ? 'expenseCredit'
                    : 'expense'
                  : 'adjustment'
            );
            return (
              <li key={index} className={stitchHome.plainRow}>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className={stitchHome.plainRowTitle}>{row.description || kind}</span>
                  <span className="text-sm text-muted-foreground">
                    {formatter.dateTime(day(row.date), dateOptions)}
                    {row.description ? ` · ${kind}` : ''}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">
                  {formatReportSpending(row.amount, formatMoney)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      )}
      <nav className="flex flex-wrap gap-4" aria-label={t('title')}>
        {firstHref && (
          <Link className={stitchHome.viewAllLink} href={firstHref} prefetch={false}>
            {t('first')}
          </Link>
        )}
        {nextHref && (
          <Link className={stitchHome.viewAllLink} href={nextHref} prefetch={false}>
            {t('next')}
          </Link>
        )}
        <Link className={stitchHome.viewAllLink} href={backHref} prefetch={false}>
          {t('back')}
        </Link>
      </nav>
    </HomeDashboardMain>
  );
}
