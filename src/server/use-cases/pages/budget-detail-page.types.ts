import type { BudgetCycleComparison } from '../budget-periods/frozen-budget-snapshot';
import type { BudgetContributionRow } from '../budgets/budget-contributions.logic';
import type { BudgetCategoryBreakdownItem } from '../budgets/budget.logic';
import type { GroupedBudgetTransaction } from '../budgets/budget-chart.logic';
import type { Account, Budget, BudgetPeriod, BudgetProgress, Category } from '@/lib/types';

export interface BudgetDetailPageData {
  cycleComparison?: BudgetCycleComparison;
  transactionCount?: number;
  contributionRows?: BudgetContributionRow[];
  contributionNet?: number;
  selectedCategory?: string | null;
  nextCursor?: string | null;
  isContinuation?: boolean;
  budget: Budget;
  progress: BudgetProgress;
  activePeriod: BudgetPeriod | null;
  periodStart: string | null;
  periodEnd: string | null;
  categoryBreakdown: BudgetCategoryBreakdownItem[];
  groupedTransactions: GroupedBudgetTransaction[];
  accounts: Account[];
  categories: Category[];
}
