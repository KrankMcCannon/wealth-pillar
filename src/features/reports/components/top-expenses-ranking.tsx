'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { roundMoney } from '@/lib/utils/money';
import { stitchHome, stitchReports } from '@/styles/home-design-foundation';
import { getBudgetProgressbarProps } from '@/features/budgets/components/budget-progress-bar';
import { useFormatCurrency } from '@/features/reports/hooks/use-format-currency';
import type { ReportsTopExpenseRow } from '@/server/use-cases/reports/report.logic';

export type TopExpenseRow = ReportsTopExpenseRow;

/** Keep the first scan short; all remaining categories can be expanded on demand. */
const RANKING_VISIBLE = 3;

interface TopExpensesRankingProps {
  items: TopExpenseRow[];
  periodExpenses: number;
  hrefForCategory?: (categoryKey: string, categoryId: string) => string | undefined;
}

function spendSharePercent(total: number, periodExpenses: number): number {
  if (periodExpenses <= 0) return 0;
  return Math.round((total / periodExpenses) * 100);
}

function RankingRowBody({
  row,
  periodExpenses,
  formatMoney,
  percentLabel,
  showChevron,
}: {
  row: TopExpenseRow;
  periodExpenses: number;
  formatMoney: (n: number) => string;
  percentLabel: string;
  showChevron: boolean;
}) {
  const isCredit = row.total < 0;
  const pct = spendSharePercent(Math.abs(row.total), periodExpenses);
  const barLabel = percentLabel ? `${row.name}, ${percentLabel}` : row.name;

  return (
    <>
      <div className={stitchReports.rankingRowHeader}>
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              'size-2.5 shrink-0 rounded-full',
              row.key === 'remaining' ? 'bg-muted-foreground' : 'bg-primary'
            )}
            style={
              row.key !== 'remaining' && row.color ? { backgroundColor: row.color } : undefined
            }
            aria-hidden
          />
          <span
            className={cn(
              stitchReports.rankingLabel,
              'truncate',
              row.key === 'remaining' && 'text-muted-foreground'
            )}
          >
            {row.name}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <span
            className={cn(
              stitchReports.rankingAmount,
              isCredit ? stitchHome.amountIncome : 'text-expense'
            )}
          >
            {formatMoney(row.total)}
          </span>
          {showChevron ? (
            <ChevronRight className={stitchReports.rankingChevron} aria-hidden />
          ) : null}
        </span>
      </div>
      {isCredit ? (
        <p className={stitchReports.rankingMeta}>{percentLabel}</p>
      ) : (
        <>
          <div
            className={cn(stitchReports.progressTrack, 'h-2')}
            {...getBudgetProgressbarProps({ percent: pct, label: barLabel })}
          >
            <div
              className={cn('h-full min-h-2 rounded-full', stitchReports.progressFillPrimary)}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
          <p className={stitchReports.rankingMeta}>{percentLabel}</p>
        </>
      )}
    </>
  );
}

export function TopExpensesRanking({
  items,
  periodExpenses,
  hrefForCategory,
}: TopExpensesRankingProps) {
  const t = useTranslations('Reports.TopExpenses');
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const canExpand = items.length > RANKING_VISIBLE;
  const { format: formatMoney } = useFormatCurrency();
  const outflowTotal = roundMoney(
    items.filter((row) => row.total > 0).reduce((sum, row) => sum + row.total, 0)
  );
  const hasCredits = items.some((row) => row.total < 0);
  const shareBase = hasCredits && outflowTotal > 0 ? outflowTotal : periodExpenses;
  const visible = expanded ? items : items.slice(0, RANKING_VISIBLE);
  const foldedItems = expanded ? [] : items.slice(RANKING_VISIBLE);
  const folded = roundMoney(foldedItems.reduce((sum, row) => sum + row.total, 0));
  const leftover = roundMoney(periodExpenses - items.reduce((sum, row) => sum + row.total, 0));
  const remainingTotal = roundMoney(folded + leftover);
  const showEmpty = periodExpenses <= 0;
  const showRemaining = !showEmpty && remainingTotal > 0;
  const remainingCount = expanded ? 0 : items.length - RANKING_VISIBLE;
  const remainingLabel =
    remainingCount > 0 && leftover <= 0
      ? t('remainingCategories', { count: remainingCount })
      : t('remainingSpending');

  if (showEmpty) {
    return (
      <section aria-labelledby="reports-top-expenses-heading" className={stitchHome.briefingPanel}>
        <h3 id="reports-top-expenses-heading" className={stitchHome.scanSectionTitle}>
          {t('title')}
        </h3>
        <div className={stitchReports.emptyWell}>{t('empty')}</div>
      </section>
    );
  }

  return (
    <section aria-labelledby="reports-top-expenses-heading" className={stitchHome.briefingPanel}>
      <h3 id="reports-top-expenses-heading" className={stitchHome.scanSectionTitle}>
        {t('title')}
      </h3>
      <div id={listId} className="flex flex-col">
        {visible.map((row) => {
          const href = hrefForCategory?.(row.key, row.id);
          const percent = spendSharePercent(Math.abs(row.total), shareBase);
          const percentLabel =
            row.total < 0 ? t('incomeOffset') : t('percentOfExpenses', { percent });
          const body = (
            <RankingRowBody
              row={row}
              periodExpenses={shareBase}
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
        {showRemaining ? (
          <div className={stitchReports.rankingRow} data-testid="reports-remaining-categories">
            <RankingRowBody
              row={{
                id: 'remaining',
                key: 'remaining',
                name: remainingLabel,
                total: remainingTotal,
                color: '',
              }}
              periodExpenses={shareBase}
              formatMoney={formatMoney}
              percentLabel={t('percentOfExpenses', {
                percent: spendSharePercent(remainingTotal, shareBase),
              })}
              showChevron={false}
            />
          </div>
        ) : null}
      </div>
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
