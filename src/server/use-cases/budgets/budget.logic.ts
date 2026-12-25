import type { LedgerEntry as Transaction } from '@/server/ledger/aggregate';
import type {
  Budget,
  BudgetProgress,
  UserBudgetSummary,
  User,
  BudgetPeriod,
  Category,
  Account,
} from '@/lib/types';
import type { DateInput } from '@/lib/utils/date-utils';
import { roundMoney } from '@/lib/utils/money';
import { filterTransactionsByPeriod, filterByCategories } from '../transactions/transaction.logic';
import { isOpenBudgetCycle, parsePeriodDates } from '../shared/period.logic';
import { getCategoryColor, getCategoryLabel } from '../categories/category.logic';
import { allocatedFromBudgets, periodBudgetAmount } from '../budget-periods/period-budgets.logic';
import {
  foldBudgetCategorySpending,
  foldBudgetSpent,
  transactionInvolvesUser,
} from '@/server/ledger';
import { ledgerRowCount } from '@/server/ledger/aggregate';

export interface BudgetCategoryBreakdownItem {
  key: string;
  label: string;
  color: string;
  spent: number;
  transactionCount: number;
}

/**
 * Filter transactions that belong to a specific budget
 */
export function filterTransactionsForBudget<T extends Transaction>(
  transactions: T[],
  budget: Budget,
  periodStart: DateInput | null,
  periodEnd: DateInput | null
): T[] {
  if (!periodStart) return [];

  const periodTransactions = filterTransactionsByPeriod(transactions, periodStart, periodEnd);
  return filterByCategories(periodTransactions, budget.categories);
}

/**
 * Transactions nel periodo che ricadono nell'unione delle categorie di più budget
 * (ogni movimento conta una sola volta — utile per grafici "tutti i budget insieme").
 */
export function filterTransactionsForBudgetsUnion<T extends Transaction>(
  transactions: T[],
  budgets: Budget[],
  periodStart: DateInput | null,
  periodEnd: DateInput | null
): T[] {
  if (!periodStart || budgets.length === 0) return [];

  const categoryKeys = new Set<string>();
  for (const budget of budgets) {
    for (const cat of budget.categories) {
      categoryKeys.add(cat);
    }
  }

  if (categoryKeys.size === 0) return [];

  const periodTransactions = filterTransactionsByPeriod(transactions, periodStart, periodEnd);
  return filterByCategories(periodTransactions, [...categoryKeys]);
}

/** Per-category spending breakdown for a single budget (transactions already scoped to budget). */
export function buildBudgetCategoryBreakdown(
  budget: Budget,
  transactions: Transaction[],
  categories: Category[],
  accounts: Account[] = [],
  userId?: string
): BudgetCategoryBreakdownItem[] {
  return budget.categories
    .map((key) => {
      const categoryTxs = transactions.filter((t) => t.category === key);
      return {
        key,
        label: getCategoryLabel(categories, key),
        color: getCategoryColor(categories, key),
        spent: effectiveSpentFromTransactions(categoryTxs, accounts, userId),
        transactionCount: ledgerRowCount(
          userId
            ? categoryTxs.filter((tx) => transactionInvolvesUser(tx, userId, accounts))
            : categoryTxs
        ),
      };
    })
    .filter((item) => item.spent > 0)
    .sort((a, b) => b.spent - a.spent);
}

/** Spesa effettiva da un elenco di transazioni (stessa regola dei singoli budget). */
export function effectiveSpentFromTransactions(
  transactions: Transaction[],
  accounts: Account[] = [],
  userId?: string
): number {
  return foldBudgetSpent(transactions, accounts, userId);
}

export interface PeriodBudgetRollup {
  budgetProgress: BudgetProgress[];
  allocated: number;
  spent: number;
  remaining: number;
  categorySpending: Record<string, number>;
}

function categorySpendingFromUnion(
  budgets: Budget[],
  transactions: Transaction[],
  periodStart: DateInput | null,
  periodEnd: DateInput | null,
  accounts: Account[],
  userId: string
): Record<string, number> {
  const unionTransactions = filterTransactionsForBudgetsUnion(
    transactions,
    budgets.filter((budget) => budget.amount > 0),
    periodStart,
    periodEnd
  );
  return foldBudgetCategorySpending(unionTransactions, accounts, userId);
}

/**
 * Each envelope folds its own categories. The database and period editor keep
 * category assignments exclusive, so a movement contributes to at most one.
 */
export function calculatePeriodBudgetRollup(
  budgets: Budget[],
  transactions: Transaction[],
  periodStart: DateInput | null,
  periodEnd: DateInput | null,
  accounts: Account[],
  userId: string
): PeriodBudgetRollup {
  const budgetProgress = calculateBudgetsWithProgress(
    budgets,
    transactions,
    periodStart,
    periodEnd,
    accounts,
    userId
  );
  const allocated = allocatedFromBudgets(budgets, periodStart);
  const spent = roundMoney(budgetProgress.reduce((sum, row) => sum + row.spent, 0));
  return {
    budgetProgress,
    allocated,
    spent,
    remaining: roundMoney(allocated - spent),
    categorySpending: categorySpendingFromUnion(
      budgets,
      transactions,
      periodStart,
      periodEnd,
      accounts,
      userId
    ),
  };
}

export function calculateEnvelopePeriodTotals(
  budgets: Budget[],
  transactions: Transaction[],
  periodStart: DateInput | null,
  periodEnd: DateInput | null,
  accounts: Account[],
  userId: string
): { allocated: number; spent: number; remaining: number } {
  const { allocated, spent, remaining } = calculatePeriodBudgetRollup(
    budgets,
    transactions,
    periodStart,
    periodEnd,
    accounts,
    userId
  );
  return { allocated, spent, remaining };
}

/**
 * Calculate progress for a single budget
 */
export function calculateBudgetProgress(
  budget: Budget,
  transactions: Transaction[],
  accounts: Account[] = [],
  userId?: string,
  periodStart?: DateInput
): BudgetProgress {
  const effectiveSpent = effectiveSpentFromTransactions(transactions, accounts, userId);
  const amount = periodBudgetAmount(budget, periodStart);
  const remaining = amount - effectiveSpent;
  const percentage = amount > 0 ? (effectiveSpent / amount) * 100 : 0;

  return {
    id: budget.id,
    description: budget.description,
    amount,
    spent: effectiveSpent,
    remaining,
    percentage,
    categories: budget.categories,
    transactionCount: ledgerRowCount(
      userId
        ? transactions.filter((tx) => transactionInvolvesUser(tx, userId, accounts))
        : transactions
    ),
  };
}

/**
 * Calculate progress for multiple budgets
 */
export function calculateBudgetsWithProgress(
  budgets: Budget[],
  transactions: Transaction[],
  periodStart: DateInput | null,
  periodEnd: DateInput | null,
  accounts: Account[] = [],
  userId?: string
): BudgetProgress[] {
  const validBudgets = budgets.filter((b) => b.amount > 0);

  // Resolve dates once per period instead of once per envelope.
  const periodTransactions = periodStart
    ? filterTransactionsByPeriod(transactions, periodStart, periodEnd)
    : [];
  return validBudgets.map((budget) => {
    const budgetTransactions = filterByCategories(periodTransactions, budget.categories);
    return calculateBudgetProgress(
      budget,
      budgetTransactions,
      accounts,
      userId ?? budget.user_id,
      periodStart
    );
  });
}

/**
 * Helper to build UserBudgetSummary from computed budget progress.
 * totalSpent is envelope utilization, distinct from deduplicated ledger spending.
 */
function buildBudgetSummary(
  user: User,
  budgetProgress: BudgetProgress[],
  activePeriod: BudgetPeriod | null | undefined,
  periodStart: ReturnType<typeof parsePeriodDates>[0],
  periodEnd: ReturnType<typeof parsePeriodDates>[1],
  totals: { allocated: number; spent: number; remaining: number }
): UserBudgetSummary {
  const overallPercentage = totals.allocated > 0 ? (totals.spent / totals.allocated) * 100 : 0;

  return {
    user,
    budgets: budgetProgress,
    activePeriod: activePeriod || undefined,
    periodStart: periodStart.toISO() || null,
    periodEnd: periodEnd.toISO() || null,
    totalBudget: totals.allocated,
    totalSpent: totals.spent,
    totalRemaining: totals.remaining,
    overallPercentage,
  };
}

/**
 * Build complete budget summary for a user (Pure Logic)
 */
export function calculateUserBudgetSummaryPure(
  user: User,
  budgets: Budget[],
  transactions: Transaction[],
  activePeriod: BudgetPeriod | null | undefined,
  now?: Date,
  accounts: Account[] = []
): UserBudgetSummary {
  if (!isOpenBudgetCycle(activePeriod)) {
    return {
      user,
      budgets: [],
      activePeriod: undefined,
      periodStart: null,
      periodEnd: null,
      totalBudget: 0,
      totalSpent: 0,
      totalRemaining: 0,
      overallPercentage: 0,
    };
  }
  const [periodStart, periodEnd] = parsePeriodDates(activePeriod, now);
  const rollup = calculatePeriodBudgetRollup(
    budgets,
    transactions,
    periodStart,
    periodEnd,
    accounts,
    user.id
  );

  return buildBudgetSummary(
    user,
    rollup.budgetProgress,
    activePeriod,
    periodStart,
    periodEnd,
    rollup
  );
}

/**
 * Build budgetsByUser object for all users in a group (Pure Logic)
 */
export function buildBudgetsByUserPure(
  groupUsers: User[],
  budgets: Budget[],
  transactions: Transaction[],
  budgetPeriods: Record<string, BudgetPeriod | null>,
  now?: Date,
  accounts: Account[] = []
): Record<string, UserBudgetSummary> {
  const budgetsByUserId = new Map<string, Budget[]>();
  for (const budget of budgets) {
    if (!budgetsByUserId.has(budget.user_id)) {
      budgetsByUserId.set(budget.user_id, []);
    }
    budgetsByUserId.get(budget.user_id)!.push(budget);
  }

  const result: Record<string, UserBudgetSummary> = {};

  for (const user of groupUsers) {
    const userBudgets = budgetsByUserId.get(user.id) || [];
    const activePeriod = budgetPeriods[user.id];

    result[user.id] = calculateUserBudgetSummaryPure(
      user,
      userBudgets,
      transactions,
      activePeriod,
      now,
      accounts
    );
  }

  return result;
}
