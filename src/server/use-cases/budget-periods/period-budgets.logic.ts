import type { Budget, BudgetPeriod } from '@/lib/types';
import { roundMoney } from '@/lib/utils/money';
import { minorUnitsToPresentation, moneyToMinorUnits } from '@/lib/utils/exact-money';
import { financialDateTime, type FinancialDateInput } from '@/lib/utils/financial-date';
import type { CreateBudgetInput } from '../budgets/types';

const BUDGET_TYPES = new Set(['monthly', 'annually']);

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseSnapshotItem(raw: unknown): Budget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const id = asString(row.id).trim();
  const description = asString(row.description).trim();
  const userId = asString(row.user_id).trim();
  const type = asString(row.type);
  const amount = Number(row.amount);
  if (!id || !description || !userId || !BUDGET_TYPES.has(type) || !Number.isFinite(amount)) {
    return null;
  }
  const categories = Array.isArray(row.categories)
    ? row.categories.filter((key): key is string => typeof key === 'string' && key.length > 0)
    : [];
  return {
    id,
    description,
    amount,
    ...(type === 'annually'
      ? {
          period_allocated_amount:
            typeof row.period_allocated_amount === 'number' &&
            Number.isFinite(row.period_allocated_amount) &&
            row.period_allocated_amount >= 0
              ? row.period_allocated_amount
              : roundMoney(amount / 12),
        }
      : {}),
    type: type as Budget['type'],
    icon: typeof row.icon === 'string' ? row.icon : null,
    categories,
    user_id: userId,
    group_id: asString(row.group_id),
    created_at: asString(row.created_at),
    updated_at: asString(row.updated_at),
  };
}

/** null = column unset (no stored envelopes). [] = this period has no envelopes. */
export function parseBudgetsSnapshot(raw: unknown): Budget[] | null {
  if (raw == null) return null;
  if (!Array.isArray(raw)) return null;
  return raw.map(parseSnapshotItem).filter((row): row is Budget => row !== null);
}

/** An empty array is an intentional historical snapshot. Only an absent value
 * can be considered for an explicit, evidence-backed repair. */
export function snapshotNeedsLiveCopy(raw: unknown): boolean {
  return raw == null;
}

export function toBudgetsSnapshot(budgets: Budget[], start?: FinancialDateInput): Budget[] {
  return budgets.map((budget) => ({
    id: budget.id,
    description: budget.description,
    amount: Number(budget.amount),
    ...(budget.type === 'annually' && start
      ? { period_allocated_amount: periodBudgetAmount(budget, start) }
      : {}),
    type: budget.type,
    icon: budget.icon ?? null,
    categories: [...budget.categories],
    user_id: budget.user_id,
    group_id: budget.group_id,
    created_at: budget.created_at,
    updated_at: budget.updated_at,
  }));
}

export function resolvePeriodBudgets(period: BudgetPeriod, liveBudgets: Budget[]): Budget[] {
  if (period.end_date == null) return liveBudgets;
  // Missing snapshot is empty history, not live rows. Restore JSON from backup/PITR only.
  return parseBudgetsSnapshot(period.budgets_snapshot) ?? [];
}

/** Closed-period editor base list. Missing snapshot is empty — never copy live. */
export function materializePeriodBudgets(period: BudgetPeriod): Budget[] {
  return parseBudgetsSnapshot(period.budgets_snapshot) ?? [];
}

/** Annual targets allocate one twelfth to each household budget cycle. */
export function periodBudgetAmount(
  budget: Pick<Budget, 'amount' | 'type' | 'period_allocated_amount'>,
  start?: FinancialDateInput | null
): number {
  if (budget.type !== 'annually') return roundMoney(budget.amount);
  if (budget.period_allocated_amount !== undefined) return budget.period_allocated_amount;
  if (!start) return roundMoney(budget.amount / 12);
  const cents = moneyToMinorUnits(budget.amount);
  const sign = cents < BigInt(0) ? -BigInt(1) : BigInt(1);
  const absolute = cents * sign;
  const month = BigInt(financialDateTime(start).month - 1);
  const allocation =
    absolute / BigInt(12) + (month < absolute % BigInt(12) ? BigInt(1) : BigInt(0));
  return minorUnitsToPresentation(allocation * sign);
}

export function allocatedFromBudgets(budgets: Budget[], start?: FinancialDateInput | null): number {
  let total = BigInt(0);
  for (const budget of budgets) {
    if (budget.amount > 0) total += moneyToMinorUnits(periodBudgetAmount(budget, start));
  }
  return minorUnitsToPresentation(total);
}

export function categoryKeysFromBudgets(budgets: Budget[]): Set<string> {
  const cats = new Set<string>();
  for (const budget of budgets) {
    if (budget.amount <= 0) continue;
    for (const key of budget.categories) cats.add(key);
  }
  return cats;
}

export function upsertPeriodBudgetList(
  list: Budget[],
  input: CreateBudgetInput,
  budgetId?: string,
  now = new Date().toISOString()
): Budget[] {
  if (budgetId) {
    const index = list.findIndex((row) => row.id === budgetId);
    if (index < 0) return list;
    const next = [...list];
    const { period_allocated_amount: _allocation, ...current } = list[index]!;
    next[index] = {
      ...current,
      description: input.description,
      amount: input.amount,
      type: input.type,
      icon: input.icon ?? null,
      categories: [...input.categories],
      updated_at: now,
    };
    return next;
  }

  return [
    ...list,
    {
      id: crypto.randomUUID(),
      description: input.description,
      amount: input.amount,
      type: input.type,
      icon: input.icon ?? null,
      categories: [...input.categories],
      user_id: input.user_id,
      group_id: input.group_id ?? '',
      created_at: now,
      updated_at: now,
    },
  ];
}

export function deletePeriodBudgetList(list: Budget[], budgetId: string): Budget[] {
  return list.filter((row) => row.id !== budgetId);
}
