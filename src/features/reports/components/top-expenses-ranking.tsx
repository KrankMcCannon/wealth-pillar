'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { minorUnitsToPresentation, moneyToMinorUnits } from '@/lib/utils/exact-money';
import { formatReportSpending } from '../utils/format-report-spending';
import { stitchHome, stitchReports } from '@/styles/home-design-foundation';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import type { ReportsTopExpenseRow } from '@/server/use-cases/reports/report.logic';

export type TopExpenseRow = ReportsTopExpenseRow;

/** Keep the first scan short; all remaining categories can be expanded on demand. */
const RANKING_VISIBLE = 3;

interface TopExpensesRankingProps {
  items: TopExpenseRow[];
  previewHref?: string | undefined;
  positiveCents?: string | undefined;
  fullList?: boolean | undefined;
  hrefForCategory?: (categoryKey: string, categoryId: string) => string | undefined;
}

function spendSharePercent(total: number, sumPositiveCents: bigint): number {
  if (total <= 0 || sumPositiveCents === BigInt(0)) return 0;
  const numerator = moneyToMinorUnits(total) * BigInt(100);
  return Number((numerator + sumPositiveCents / BigInt(2)) / sumPositiveCents);
}

function RankingRowBody({
  row,
  percent,
  formatMoney,
  percentLabel,
  showChevron,
}: {
  row: Pick<TopExpenseRow, 'name' | 'total'>;
  percent?: number;
  formatMoney: (n: number) => string;
  percentLabel: string | null;
  showChevron: boolean;
}) {
  const isCredit = row.total < 0;

  return (
    <>
      <div className={cn(stitchReports.rankingRowHeader, 'flex-wrap')}>
        <span className="flex min-w-0 flex-[1_1_10ch] items-center gap-2">
          <span className={cn(stitchReports.rankingLabel, 'min-w-0 break-words')}>{row.name}</span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap">
          <span
            className={cn(
              stitchReports.rankingAmount,
              isCredit
                ? stitchHome.amountIncome
                : row.total > 0
                  ? 'text-expense'
                  : 'text-foreground'
            )}
          >
            {formatReportSpending(row.total, formatMoney)}
          </span>
          {showChevron ? (
            <ChevronRight className={stitchReports.rankingChevron} aria-hidden />
          ) : null}
        </span>
      </div>
      {percent !== undefined && percentLabel ? (
        <>
          <div className={cn(stitchReports.progressTrack, 'h-2')} aria-hidden="true">
            <div
              className="h-full min-h-2 rounded-full bg-muted-foreground"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className={stitchReports.rankingMeta}>{percentLabel}</p>
        </>
      ) : percentLabel ? (
        <p className={stitchReports.rankingMeta}>{percentLabel}</p>
      ) : null}
    </>
  );
}

export function TopExpensesRanking({
  items,
  hrefForCategory,
  previewHref,
  positiveCents,
  fullList = false,
}: TopExpensesRankingProps) {
  const t = useTranslations('Reports.TopExpenses');
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const activeItems = items.filter((row) => row.contributionCount > 0);
  const canExpand = !fullList && !previewHref && activeItems.length > RANKING_VISIBLE;
  const { format: formatMoney } = useFormatCurrency();
  const sumCents = (rows: TopExpenseRow[]) =>
    rows.reduce((total, row) => total + moneyToMinorUnits(row.total), BigInt(0));
  const shareBase =
    positiveCents === undefined
      ? sumCents(activeItems.filter((row) => row.total > 0))
      : BigInt(positiveCents);
  const visible = expanded || fullList ? activeItems : activeItems.slice(0, RANKING_VISIBLE);
  const folded = expanded || fullList || previewHref ? [] : activeItems.slice(RANKING_VISIBLE);

  if (activeItems.length === 0) {
    return (
      <section aria-labelledby="reports-top-expenses-heading" className={stitchHome.briefingPanel}>
        <h2 id="reports-top-expenses-heading" className={stitchHome.scanSectionTitle}>
          {t('title')}
        </h2>
        <div className={stitchReports.emptyWell}>{t('empty')}</div>
      </section>
    );
  }

  return (
    <section aria-labelledby="reports-top-expenses-heading" className={stitchHome.briefingPanel}>
      <h2 id="reports-top-expenses-heading" className={stitchHome.scanSectionTitle}>
        {t('title')}
      </h2>
      <div id={listId} className="flex flex-col">
        {visible.map((row) => {
          const href = hrefForCategory?.(row.key, row.id);
          const percent = spendSharePercent(row.total, shareBase);
          const percentLabel =
            row.total < 0
              ? t('incomeOffset')
              : row.total === 0
                ? t('offset')
                : t('percentOfExpenses', { percent });
          const body = (
            <RankingRowBody
              row={row}
              {...(row.total > 0 ? { percent } : {})}
              formatMoney={formatMoney}
              percentLabel={percentLabel}
              showChevron={Boolean(href)}
            />
          );
          if (href) {
            return (
              <Link
                key={row.id}
                href={href}
                prefetch={false}
                className={stitchReports.rankingRowLink}
              >
                {body}
              </Link>
            );
          }
          return (
            <div key={row.id} className={stitchReports.rankingRow}>
              {body}
            </div>
          );
        })}
        {folded.length ? (
          <div className={stitchReports.rankingRow} data-testid="reports-remaining-categories">
            <RankingRowBody
              row={{
                name: t('remainingCategories', { count: folded.length }),
                total: minorUnitsToPresentation(sumCents(folded)),
              }}
              formatMoney={formatMoney}
              percentLabel={null}
              showChevron={false}
            />
          </div>
        ) : null}
      </div>
      {previewHref ? (
        <Link prefetch={false} href={previewHref} className={stitchHome.viewAllLink}>
          {t('showAll')}
        </Link>
      ) : null}
      {canExpand ? (
        <Button
          variant="ghost"
          className="mt-2 min-h-11 text-muted-foreground"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t('showLess') : t('showAll')}
        </Button>
      ) : null}
    </section>
  );
}
