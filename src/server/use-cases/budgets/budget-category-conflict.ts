export class BudgetCategoryConflictError extends Error {
  constructor() {
    super('BUDGET_CATEGORY_ALREADY_ASSIGNED');
    this.name = 'BudgetCategoryConflictError';
  }
}

export function isBudgetCategoryConflict(error: unknown): boolean {
  let candidate = error;
  for (let depth = 0; depth < 4 && candidate && typeof candidate === 'object'; depth += 1) {
    const postgresError = candidate as {
      code?: unknown;
      constraint?: unknown;
      constraint_name?: unknown;
      cause?: unknown;
    };
    if (
      postgresError.code === '23505' &&
      (postgresError.constraint ?? postgresError.constraint_name) ===
        'budget_categories_user_category_key'
    ) {
      return true;
    }
    candidate = postgresError.cause;
  }
  return false;
}

export function assertBudgetCategoriesExclusive(
  budgets: Array<{ id: string; categories: string[] }>,
  targetCategories: string[],
  targetBudgetId?: string
): void {
  const targetSet = new Set(targetCategories);
  if (targetSet.size !== targetCategories.length) throw new BudgetCategoryConflictError();

  for (const budget of budgets) {
    if (budget.id === targetBudgetId) continue;
    if (budget.categories.some((category) => targetSet.has(category))) {
      throw new BudgetCategoryConflictError();
    }
  }
}
