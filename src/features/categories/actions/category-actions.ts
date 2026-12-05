'use server';

import { getTranslations } from 'next-intl/server';

import { getCurrentUser } from '@/lib/auth/cached-auth';
import {
  getAllCategoriesUseCase,
  getAvailableCategoriesUseCase,
  getCategoryByIdUseCase,
  createCategoryUseCase,
  updateCategoryUseCase,
  deleteCategoryUseCase,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from '@/server/use-cases/categories/category.use-cases';
import { isValidColor, isSystemCategory } from '@/server/use-cases/categories/category.logic';
import type { Category } from '@/lib/types';
import type { ServiceResult } from '@/lib/types/service-result';
import { runDurableAction } from '@/lib/server-action/run-durable-action';
import { performanceStage, tracePerformance } from '@/server/db/performance-trace';
import { getUsedCategoryKeysByGroupUseCase } from '@/server/use-cases/transactions/get-transactions.use-case';

async function getCategoryActionTranslator(locale?: string) {
  if (locale) {
    return getTranslations({ locale, namespace: 'Categories.Actions' });
  }
  return getTranslations('Categories.Actions');
}

/**
 * Validates category input
 */
function validateCategoryInput(
  input: CreateCategoryInput,
  t: Awaited<ReturnType<typeof getTranslations>>
): string | null {
  if (!input.label || input.label.trim() === '') return t('errors.labelRequired');
  if (!input.key || input.key.trim() === '') return t('errors.keyRequired');
  if (!input.icon || input.icon.trim() === '') return t('errors.iconRequired');
  if (!input.color || input.color.trim() === '') return t('errors.colorRequired');

  if (!isValidColor(input.color)) {
    return t('errors.colorInvalid');
  }

  return null;
}

/**
 * Validates category update input
 */
function validateUpdateCategoryInput(
  input: UpdateCategoryInput,
  t: Awaited<ReturnType<typeof getTranslations>>
): string | null {
  if (input.label !== undefined && input.label.trim() === '') return t('errors.labelEmpty');
  if (input.icon !== undefined && input.icon.trim() === '') return t('errors.iconEmpty');

  if (input.color !== undefined) {
    if (input.color.trim() === '') return t('errors.colorEmpty');
    if (!isValidColor(input.color)) return t('errors.colorInvalid');
  }

  return null;
}

/**
 * Server action to get all categories
 */
export async function getAllCategoriesAction(): Promise<ServiceResult<Category[]>> {
  try {
    // Authentication check (cached per request)
    const currentUser = await getCurrentUser();
    if (!currentUser?.group_id) {
      // If no group (e.g. onboarding), return system default categories from DB
      const result = await getAllCategoriesUseCase();
      return { data: result, error: null };
    }

    // Fetch available categories (System + Group Custom) using Service
    // Note: CategoryService.getAvailableCategories handles strict isolation
    const categories = await getAvailableCategoriesUseCase(currentUser.group_id);
    return { data: categories, error: null };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error.message : 'Failed to load categories',
    };
  }
}

/** Read usage only on the category management surfaces; never accept a group from the caller. */
export async function getCategoryManagementAction(): Promise<
  ServiceResult<{
    categories: Category[];
    usedCategoryKeys: string[];
  }>
> {
  try {
    const groupId = (await getCurrentUser())?.group_id;
    if (!groupId) return { data: null, error: 'CATEGORY_MANAGEMENT_UNAVAILABLE' };
    const [categories, used] = await tracePerformance('category-management', () =>
      Promise.all([
        performanceStage('categories', () => getAvailableCategoriesUseCase(groupId)),
        performanceStage('used-categories', () => getUsedCategoryKeysByGroupUseCase(groupId)),
      ])
    );
    const customKeys = new Set(categories.filter((c) => c.group_id === groupId).map((c) => c.key));
    return {
      data: { categories, usedCategoryKeys: used.filter((key) => customKeys.has(key)) },
      error: null,
    };
  } catch {
    return { data: null, error: 'CATEGORY_MANAGEMENT_UNAVAILABLE' };
  }
}

/**
 * Server action to create a new category
 */
export async function createCategoryAction(
  input: CreateCategoryInput,
  locale?: string
): Promise<ServiceResult<Category>> {
  let t: Awaited<ReturnType<typeof getTranslations>> | null = null;
  try {
    t = await getCategoryActionTranslator(locale);
    // Authentication check (cached per request)
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return { data: null, error: t('errors.unauthenticated') };
    }

    // Validation
    if (!input.group_id) return { data: null, error: t('errors.groupRequired') };

    // Permission: User must belong to the group
    if (currentUser.group_id !== input.group_id) {
      return { data: null, error: t('errors.permissionDenied') };
    }

    // Input Validation
    const validationError = validateCategoryInput(input, t);
    if (validationError) {
      return { data: null, error: validationError };
    }

    const category = await createCategoryUseCase(input);

    if (category) {
      // Invalidate caches
      // Service handles some tags, but actions might need broader revalidation if needed
      // Service handles CATEGORIES tag.

      return { data: category, error: null };
    }

    return { data: null, error: t('errors.createFailed') };
  } catch (error) {
    return {
      data: null,
      error:
        error instanceof Error
          ? error.message
          : (t?.('errors.createFailed') ?? 'Failed to create category'),
    };
  }
}

/**
 * Server action to update an existing category
 */
export async function updateCategoryAction(
  id: string,
  input: UpdateCategoryInput,
  locale?: string
): Promise<ServiceResult<Category>> {
  let t: Awaited<ReturnType<typeof getTranslations>> | null = null;
  try {
    t = await getCategoryActionTranslator(locale);
    // Authentication check (cached per request)
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return { data: null, error: t('errors.unauthenticated') };
    }

    const existingCategory = await getCategoryByIdUseCase(id);
    if (!existingCategory) return { data: null, error: t('errors.notFound') };

    if (isSystemCategory(existingCategory)) {
      return { data: null, error: t('errors.systemImmutable') };
    }

    // Permission check
    if (currentUser.group_id !== existingCategory.group_id) {
      return { data: null, error: t('errors.permissionDenied') };
    }

    // Validation
    const validationError = validateUpdateCategoryInput(input, t);
    if (validationError) {
      return { data: null, error: validationError };
    }

    const category = await updateCategoryUseCase(id, input);

    if (category) {
      return { data: category, error: null };
    }

    return { data: null, error: t('errors.updateFailed') };
  } catch (error) {
    return {
      data: null,
      error:
        error instanceof Error
          ? error.message
          : (t?.('errors.updateFailed') ?? 'Failed to update category'),
    };
  }
}

/**
 * Server action to delete a category
 */
export async function deleteCategoryAction(
  id: string,
  locale?: string,
  operationId?: string
): Promise<ServiceResult<{ id: string }>> {
  return runDurableAction('deleteCategoryAction', [id, locale], operationId, async () => {
    let t: Awaited<ReturnType<typeof getTranslations>> | null = null;
    try {
      t = await getCategoryActionTranslator(locale);
      const currentUser = await getCurrentUser();
      if (!currentUser) return { data: null, error: t('errors.unauthenticated') };

      const existingCategory = await getCategoryByIdUseCase(id);
      if (!existingCategory) return { data: null, error: t('errors.notFound') };

      if (isSystemCategory(existingCategory))
        return { data: null, error: t('errors.systemImmutable') };

      if (currentUser.group_id !== existingCategory.group_id)
        return { data: null, error: t('errors.permissionDenied') };

      const result = await deleteCategoryUseCase(id);
      return result
        ? { data: result, error: null }
        : { data: null, error: t('errors.deleteFailed') };
    } catch (error) {
      if (error instanceof Error && error.message === 'CATEGORY_IN_USE')
        return { data: null, error: t?.('errors.hasDependencies') ?? 'Category is in use' };
      return {
        data: null,
        error:
          error instanceof Error
            ? error.message
            : (t?.('errors.deleteFailed') ?? 'Failed to delete category'),
      };
    }
  });
}
