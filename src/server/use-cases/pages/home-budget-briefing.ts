import { financialDateKey } from '@/lib/utils/financial-date';
import type { UserBudgetSummary } from '@/lib/types';

export interface HomeBudgetRow {
  id: string;
  description: string;
  ownerName: string;
  remaining: number;
  percentage: number;
  periodEnd: string | null;
}

function top(rows: HomeBudgetRow[]) {
  return rows.sort((a, b) => b.percentage - a.percentage || a.id.localeCompare(b.id)).slice(0, 3);
}

/** Send only the actionable envelopes in each authorized perspective. */
export function buildHomeBudgetBriefing(
  summaries: Record<string, UserBudgetSummary>,
  userIds: string[]
) {
  const all: HomeBudgetRow[] = [];
  const byUserId = Object.fromEntries(
    userIds.map((id) => {
      const summary = summaries[id];
      const rows = summary?.activePeriod
        ? summary.budgets.map(({ id: budgetId, description, remaining, percentage }) => ({
            id: budgetId,
            description,
            remaining,
            percentage,
            ownerName: summary.user.name ?? '',
            periodEnd: summary.activePeriod?.end_date
              ? financialDateKey(summary.activePeriod.end_date)
              : null,
          }))
        : [];
      all.push(...rows);
      return [id, top(rows)];
    })
  );
  return { all: top(all), byUserId };
}
