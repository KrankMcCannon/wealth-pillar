import { describe, expect, it } from 'vitest';
import {
  assertBudgetCategoriesExclusive,
  BudgetCategoryConflictError,
  isBudgetCategoryConflict,
} from './budget-category-conflict';

describe('budget category exclusivity', () => {
  it('rejects repeated categories in one assignment', () => {
    expect(() => assertBudgetCategoriesExclusive([], ['food', 'food'])).toThrow(
      BudgetCategoryConflictError
    );
  });

  it('rejects categories assigned to another budget in the same list', () => {
    expect(() =>
      assertBudgetCategoriesExclusive(
        [
          { id: 'existing', categories: ['food'] },
          { id: 'target', categories: ['transport'] },
        ],
        ['food'],
        'target'
      )
    ).toThrow(BudgetCategoryConflictError);
  });

  it('allows replacing a budget with its existing categories', () => {
    expect(() =>
      assertBudgetCategoriesExclusive([{ id: 'target', categories: ['food'] }], ['food'], 'target')
    ).not.toThrow();
  });

  it('recognizes the database uniqueness violation used by concurrent writes', () => {
    expect(
      isBudgetCategoryConflict({
        code: '23505',
        constraint: 'budget_categories_user_category_key',
      })
    ).toBe(true);
    expect(isBudgetCategoryConflict({ code: '23505', constraint: 'budgets_pkey' })).toBe(false);
  });
});
