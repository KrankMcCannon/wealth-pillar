import { BudgetsRepository } from '@/server/repositories/budgets.repository';
import type { CreateBudgetInput } from './types';
import type { Budget } from '@/lib/types';
import { getUserGroupIdUseCase } from '../users/user.use-cases';
import {
  validateRequiredString,
  validatePositiveNumber,
  validateEnum,
  validateNonEmptyArray,
  validateId,
  validateMinLength,
} from '@/lib/utils/validation-utils';
import { invalidateBudgetCaches } from '@/lib/utils/cache-utils';
import { financialTransaction } from '@/server/repositories/db-executor';
import {
  assertBudgetCategoriesExclusive,
  BudgetCategoryConflictError,
  isBudgetCategoryConflict,
} from './budget-category-conflict';

export async function createBudgetUseCase(data: CreateBudgetInput): Promise<Budget> {
  const description = validateRequiredString(data.description, 'Description');
  validateMinLength(description, 2, 'Description');
  validatePositiveNumber(data.amount, 'Amount');
  validateEnum(data.type, ['monthly', 'annually'] as const, 'Budget type');
  validateNonEmptyArray(data.categories, 'category');
  assertBudgetCategoriesExclusive([], data.categories);
  validateId(data.user_id, 'User ID');

  const groupId = await getUserGroupIdUseCase(data.user_id);
  if (!groupId || (data.group_id && data.group_id !== groupId)) {
    throw new Error('Permesso negato');
  }

  const insertData = {
    description,
    amount: data.amount.toString(),
    type: data.type,
    icon: data.icon || null,
    categories: data.categories,
    user_id: data.user_id,
    group_id: groupId,
  };

  let budget: Budget;
  try {
    budget = await financialTransaction((tx) => BudgetsRepository.create(insertData, tx));
  } catch (error) {
    if (isBudgetCategoryConflict(error)) throw new BudgetCategoryConflictError();
    throw error;
  }

  invalidateBudgetCaches({ userId: data.user_id, groupId });

  return budget;
}
