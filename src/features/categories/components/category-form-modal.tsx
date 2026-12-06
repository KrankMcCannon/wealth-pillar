'use client';

import { useRouter } from '@/i18n/routing';
import { useCallback, useMemo } from 'react';
import { z } from 'zod';
import { useLocale, useTranslations } from 'next-intl';
import type { Category } from '@/lib';
import { getTempId } from '@/lib/utils/temp-id';
import { getDefaultColor, isValidColor } from '@/server/use-cases/categories/category.logic';
import {
  createCategoryAction,
  updateCategoryAction,
  deleteCategoryAction,
} from '@/features/categories';
import { useCategoryUsage } from './use-category-usage';
import { isSystemCategory } from '@/features/categories/utils/category-helpers';
import {
  EntityFormModal,
  EntityFormFooter,
  useEntityFormRowReset,
  useEntityFormSubmit,
} from '@/components/form';
import { toast } from '@/hooks/use-toast';
import { useFinancialCommand } from '@/hooks/use-financial-command';
import { useRequiredGroupId } from '@/hooks';
import { useCategories, useReferenceDataStore } from '@/stores/reference-data-store';
import { CategoryFormFields, type CategoryFormData } from './category-form-fields';

interface CategoryFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editId?: string | null;
}

function CategoryFormModal({ isOpen, onClose, editId }: Readonly<CategoryFormModalProps>) {
  const router = useRouter();
  const t = useTranslations('Categories.FormModal');
  const tStatus = useTranslations('FormStatus');
  const locale = useLocale();
  const groupId = useRequiredGroupId();
  const financialCommand = useFinancialCommand();

  const storeCategories = useCategories();
  const addCategory = useReferenceDataStore((state) => state.addCategory);
  const updateCategory = useReferenceDataStore((state) => state.updateCategory);
  const removeCategory = useReferenceDataStore((state) => state.removeCategory);

  const isEditMode = Boolean(editId);
  const editingCategory = useMemo(
    () => (editId ? storeCategories.find((cat) => cat.id === editId) : undefined),
    [editId, storeCategories]
  );
  const isCustomCategory = editingCategory ? !isSystemCategory(editingCategory) : true;
  const verifiedKey = isOpen && isEditMode && isCustomCategory ? editingCategory?.key : undefined;
  const verifiedId = verifiedKey ? editId : null;
  const { status: usageStatus, retry: retryUsage } = useCategoryUsage(
    verifiedId && verifiedKey ? { id: verifiedId, key: verifiedKey, groupId } : null
  );
  const canDelete = usageStatus === 'unused';
  const title = isEditMode ? t('title.edit') : t('title.create');

  const categorySchema = useMemo(
    () =>
      z.object({
        label: z.string().trim().min(1, t('validation.labelRequired')),
        key: z.string().min(1, t('validation.keyRequired')).trim(),
        icon: z.string().min(1, t('validation.iconRequired')).trim(),
        color: z
          .string()
          .min(1, t('validation.colorRequired'))
          .trim()
          .refine((val) => isValidColor(val), {
            message: t('validation.colorInvalid'),
          }),
      }),
    [t]
  );

  const createDefaults = useMemo(
    (): CategoryFormData => ({
      label: '',
      key: '',
      icon: 'Tag',
      color: getDefaultColor(),
    }),
    []
  );

  const getEditValuesSync = useCallback(
    (id: string): CategoryFormData | undefined => {
      const category = storeCategories.find((cat) => cat.id === id);
      if (!category) return undefined;
      return {
        label: category.label,
        key: category.key,
        icon: category.icon,
        color: category.color,
      };
    },
    [storeCategories]
  );

  const { resetValues } = useEntityFormRowReset({
    editId,
    createValues: createDefaults,
    getEditValuesSync,
  });

  const buildPayload = useCallback(
    (data: CategoryFormData) => ({
      label: data.label.trim(),
      key: data.key.trim(),
      icon: data.icon.trim(),
      color: data.color.trim().toUpperCase(),
      group_id: groupId,
    }),
    [groupId]
  );

  const applyCreateOptimistic = useCallback(
    (payload: ReturnType<typeof buildPayload>) => {
      const tempId = getTempId('temp-category');
      const now = new Date().toISOString();
      const optimisticCategory: Category = {
        id: tempId,
        created_at: now,
        updated_at: now,
        ...payload,
      };
      addCategory(optimisticCategory);
      return tempId;
    },
    [addCategory]
  );

  const commitCreate = useCallback(
    (handle: string | { originalCategory: Category; id: string }, result: Category) => {
      if (typeof handle !== 'string') return;
      removeCategory(handle);
      addCategory(result);
    },
    [addCategory, removeCategory]
  );

  const rollbackCreate = useCallback(
    (handle: string | { originalCategory: Category; id: string }) => {
      if (typeof handle !== 'string') return;
      removeCategory(handle);
    },
    [removeCategory]
  );

  const applyUpdateOptimistic = useCallback(
    (id: string, payload: ReturnType<typeof buildPayload>) => {
      const originalCategory = storeCategories.find((cat) => cat.id === id);
      if (!originalCategory) {
        throw new Error(t('errors.notFound'));
      }
      updateCategory(id, {
        label: payload.label,
        icon: payload.icon,
        color: payload.color,
      });
      return { originalCategory, id };
    },
    [storeCategories, t, updateCategory]
  );

  const commitUpdate = useCallback(
    (handle: string | { originalCategory: Category; id: string }, result: Category) => {
      if (typeof handle === 'string') return;
      updateCategory(handle.id, result);
    },
    [updateCategory]
  );

  const rollbackUpdate = useCallback(
    (handle: string | { originalCategory: Category; id: string }) => {
      if (typeof handle === 'string') return;
      updateCategory(handle.id, handle.originalCategory);
    },
    [updateCategory]
  );

  const getSuccessToast = useCallback(
    (edit: boolean) =>
      edit
        ? { title: t('toast.updatedTitle'), description: t('toast.updatedDescription') }
        : { title: t('toast.createdTitle'), description: t('toast.createdDescription') },
    [t]
  );

  const formatErrorDescription = useCallback(
    (error: string, edit: boolean) =>
      edit
        ? `${error}\n\n${t('toast.revertedHint')}`
        : `${error}\n\n${t('toast.optimisticCreateFailedHint')}`,
    [t]
  );

  const handleSubmit = useEntityFormSubmit<
    CategoryFormData,
    ReturnType<typeof buildPayload>,
    Category,
    string | { originalCategory: Category; id: string }
  >({
    refreshAfterUncertain: () => router.refresh(),
    submissionKey: 'category',
    isEditMode,
    editId,
    onClose,
    buildPayload,
    createAction: (payload) => createCategoryAction(payload, locale),
    updateAction: (id, payload) =>
      updateCategoryAction(
        id,
        { label: payload.label, icon: payload.icon, color: payload.color },
        locale
      ),
    applyCreateOptimistic,
    commitCreate,
    rollbackCreate,
    applyUpdateOptimistic,
    commitUpdate,
    rollbackUpdate,
    getSuccessToast,
    errorToast: { title: t('toast.errorTitle') },
    formatErrorDescription,
    unknownErrorMessage: t('errors.unknown'),
  });

  const handleDelete = useCallback(async () => {
    if (!editId) return;
    const category = storeCategories.find((c) => c.id === editId);
    if (!category) return;

    try {
      const result = await financialCommand(
        'deleteCategoryAction',
        [editId, locale],
        (operationId, args) => deleteCategoryAction(...args, operationId)
      );
      if (result.error) {
        toast({
          title: t('toast.errorTitle'),
          description: result.errorCode === 'OUTCOME_UNKNOWN' ? tStatus('pending') : result.error,
          variant: 'destructive',
        });
        return result.errorCode === 'OUTCOME_UNKNOWN'
          ? { status: 'uncertain' as const }
          : { status: 'rejected' as const };
      }
      removeCategory(editId);
      toast({
        title: t('toast.deletedTitle'),
        description: t('toast.deletedDescription'),
        variant: 'success',
      });
    } catch {
      toast({
        title: t('toast.errorTitle'),
        description: tStatus('pending'),
        variant: 'destructive',
      });
      return { status: 'uncertain' as const };
    }
  }, [editId, financialCommand, locale, removeCategory, storeCategories, t, tStatus]);

  const verifyDelete = useCallback(async () => {
    if (!editId) return { status: 'uncertain' as const };
    const result = await financialCommand.verify('deleteCategoryAction', [editId, locale]);
    if (result.status !== 'committed') return { status: 'uncertain' as const };
    if (result.result.error) return { status: 'rejected' as const };
    removeCategory(editId);
    toast({
      title: t('toast.deletedTitle'),
      description: t('toast.deletedDescription'),
      variant: 'success',
    });
    return { status: 'confirmed' as const };
  }, [editId, financialCommand, locale, removeCategory, t]);

  return (
    <EntityFormModal<CategoryFormData>
      isOpen={isOpen}
      onClose={onClose}
      protectUnsavedChanges
      title={title}
      schema={categorySchema}
      defaultValues={createDefaults}
      resetValues={resetValues ?? createDefaults}
      bodyClassName="px-4 py-4 sm:px-6 sm:py-5"
      wrapperProps={{ className: 'max-w-md' }}
      {...(canDelete
        ? {
            deletion: {
              enabled: true,
              title: t('deleteDialogTitle'),
              message: t('deleteConfirm'),
              confirmText: t('buttons.delete'),
              cancelText: t('buttons.cancel'),
              onDelete: handleDelete,
              onVerify: verifyDelete,
              testId: 'category-form-delete',
            },
          }
        : {})}
      onSubmit={handleSubmit}
      footer={(_, isSubmitting, { requestClose }) => (
        <EntityFormFooter
          isSubmitting={isSubmitting}
          submitLabel={isEditMode ? t('buttons.save') : t('buttons.create')}
          onCancel={requestClose}
        />
      )}
    >
      {(form) => (
        <>
          <CategoryFormFields form={form} isEditMode={isEditMode} />
          {verifiedId && usageStatus !== 'unused' ? (
            <div className="space-y-1">
              <p
                role={usageStatus === 'error' ? 'alert' : 'status'}
                className="text-sm text-muted-foreground"
              >
                {t(
                  usageStatus === 'used'
                    ? 'usageBlocked'
                    : usageStatus === 'error'
                      ? 'usageUnavailable'
                      : 'usageChecking'
                )}
              </p>
              {usageStatus === 'error' ? (
                <button type="button" className="min-h-11 underline" onClick={retryUsage}>
                  {t('retryUsage')}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </EntityFormModal>
  );
}

export default CategoryFormModal;
