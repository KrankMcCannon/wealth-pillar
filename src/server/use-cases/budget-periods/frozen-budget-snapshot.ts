import type { Budget, BudgetPeriod } from '@/lib/types';
import { financialDateKey, financialDateTime } from '@/lib/utils/financial-date';
import { minorUnitsToPresentation, moneyToMinorUnits } from '@/lib/utils/exact-money';
import { parseBudgetsSnapshot, periodBudgetAmount } from './period-budgets.logic';

export interface CycleWindow {
  id: string;
  start: string;
  end: string;
}

export interface SavedEnvelope {
  id: string;
  name: string;
  allocated: number;
  spent: number;
  categories: string[];
}

type FrozenSnapshot =
  | { kind: 'saved'; window: CycleWindow; rows: SavedEnvelope[] }
  | { kind: 'missing' | 'unverified' };

export function budgetCycleWindow(period: BudgetPeriod): CycleWindow | null {
  if (!period.end_date) return null;
  try {
    const start = financialDateKey(period.start_date);
    const end = financialDateKey(period.end_date);
    return start <= end ? { id: period.id, start, end } : null;
  } catch {
    return null;
  }
}

/** Reconstruct only from a coherent frozen category ledger and its envelope
 * definitions. Never use live rows, labels or current category assignments. */
export function readFrozenBudgetSnapshot(period: BudgetPeriod, groupId: string): FrozenSnapshot {
  if (
    !Array.isArray(period.budgets_snapshot) ||
    period.snapshot_at == null ||
    period.spendable_spent == null ||
    period.category_spending == null
  )
    return { kind: 'missing' };

  const window = budgetCycleWindow(period);
  const snapshotMillis = new Date(period.snapshot_at).getTime();
  const raw = period.category_spending;
  const budgets = parseBudgetsSnapshot(period.budgets_snapshot);
  const strictDefinitions = period.budgets_snapshot.every((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const value = item as Record<string, unknown>;
    return (
      (typeof value.amount === 'number' || typeof value.amount === 'string') &&
      String(value.amount).trim() !== '' &&
      Array.isArray(value.categories) &&
      value.categories.every((key: unknown) => typeof key === 'string' && key.trim() !== '')
    );
  });
  if (
    !window ||
    period.is_active ||
    period.group_id !== groupId ||
    !Number.isFinite(snapshotMillis) ||
    !strictDefinitions ||
    !budgets ||
    budgets.length !== period.budgets_snapshot.length ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    return { kind: 'unverified' };

  try {
    const categories = new Map<string, bigint>();
    for (const [key, value] of Object.entries(raw)) {
      if (!key || (typeof value !== 'number' && typeof value !== 'string'))
        return { kind: 'unverified' };
      categories.set(key, moneyToMinorUnits(value));
    }
    const ids = new Set<string>();
    const assigned = new Set<string>();
    let total = BigInt(0);
    const rows: SavedEnvelope[] = [];
    for (const budget of budgets) {
      const updatedMillis = new Date(budget.updated_at).getTime();
      if (
        budget.user_id !== period.user_id ||
        budget.group_id !== groupId ||
        ids.has(budget.id) ||
        !Number.isFinite(updatedMillis) ||
        updatedMillis > snapshotMillis ||
        !Number.isFinite(new Date(budget.created_at).getTime()) ||
        !Number.isFinite(budget.amount) ||
        budget.amount < 0
      )
        return { kind: 'unverified' };
      ids.add(budget.id);
      if (budget.amount === 0) continue;
      const allocated = periodBudgetAmount(budget);
      let net = BigInt(0);
      for (const category of budget.categories) {
        if (assigned.has(category)) return { kind: 'unverified' };
        assigned.add(category);
        net += categories.get(category) ?? BigInt(0);
      }
      const spent = net > BigInt(0) ? net : BigInt(0);
      rows.push({
        id: budget.id,
        name: budget.description,
        allocated,
        spent: minorUnitsToPresentation(spent),
        categories: [...budget.categories],
      });
      total += spent;
    }
    if (
      total !== moneyToMinorUnits(period.spendable_spent) ||
      [...categories].some(([key, net]) => net !== BigInt(0) && !assigned.has(key))
    )
      return { kind: 'unverified' };
    return { kind: 'saved', window, rows };
  } catch {
    return { kind: 'unverified' };
  }
}

export interface EnvelopeCycleComparison {
  current: CycleWindow;
  previous: CycleWindow;
  currentEnvelope: SavedEnvelope;
  previousEnvelope: SavedEnvelope;
  spendDelta: number | null;
  limitDelta: number;
  categorySetChanged: boolean;
  differentLengths: boolean;
}

export type BudgetCycleComparison =
  | { kind: 'compared'; data: EnvelopeCycleComparison }
  | { kind: 'noActive' | 'noPrevious' | 'missing' | 'unverified' | 'differentEnvelope' };

export function isPreviousCycle(current: CycleWindow, previous: CycleWindow) {
  return previous.start < current.start && previous.end < current.start;
}

export function compareEnvelopeCycles(
  current: CycleWindow,
  previous: CycleWindow,
  currentEnvelope: SavedEnvelope,
  previousEnvelope: SavedEnvelope
): EnvelopeCycleComparison {
  const priorKeys = new Set(previousEnvelope.categories);
  const categorySetChanged =
    priorKeys.size !== new Set(currentEnvelope.categories).size ||
    currentEnvelope.categories.some((key) => !priorKeys.has(key));
  const duration = ({ start, end }: CycleWindow) =>
    financialDateTime(end).diff(financialDateTime(start), 'days').days;
  const differentLengths = duration(current) !== duration(previous);
  const subtract = (a: number, b: number) =>
    minorUnitsToPresentation(moneyToMinorUnits(a) - moneyToMinorUnits(b));
  return {
    current,
    previous,
    currentEnvelope,
    previousEnvelope,
    categorySetChanged,
    differentLengths,
    spendDelta:
      categorySetChanged || differentLengths
        ? null
        : subtract(currentEnvelope.spent, previousEnvelope.spent),
    limitDelta: subtract(currentEnvelope.allocated, previousEnvelope.allocated),
  };
}

export function readActiveEnvelopeComparison(
  budget: Budget,
  spent: number,
  current: CycleWindow,
  predecessors: BudgetPeriod[]
): BudgetCycleComparison {
  const [previous, second] = predecessors;
  if (!previous) return { kind: 'noPrevious' };
  const saved = readFrozenBudgetSnapshot(previous, budget.group_id);
  if (saved.kind !== 'saved') return { kind: saved.kind };
  if (
    (second && financialDateKey(second.start_date) === saved.window.start) ||
    previous.user_id !== budget.user_id ||
    !isPreviousCycle(current, saved.window)
  )
    return { kind: 'unverified' };
  const previousEnvelope = saved.rows.find(({ id }) => id === budget.id);
  if (!previousEnvelope) return { kind: 'differentEnvelope' };
  return {
    kind: 'compared',
    data: compareEnvelopeCycles(
      current,
      saved.window,
      {
        id: budget.id,
        name: budget.description,
        allocated: periodBudgetAmount(budget, current.start),
        spent,
        categories: budget.categories,
      },
      previousEnvelope
    ),
  };
}
