'use client';

import { useFinancialCommand } from '@/hooks/use-financial-command';

import { useRouter } from '@/i18n/routing';

import { useCallback, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { Account, AccountLiquidity } from '@/lib/types';
import { resolveAccountLiquidity } from '@/lib/utils/account-classification';
import { getTempId } from '@/lib/utils/temp-id';
import { createAccountAction, updateAccountAction, deleteAccountAction } from '@/features/accounts';
import {
  EntityFormModal,
  EntityFormFooter,
  useEntityFormPermissions,
  useEntityFormRowReset,
  useEntityFormSubmit,
} from '@/components/form';
import { useAccounts, useReferenceDataStore } from '@/stores/reference-data-store';
import { toast } from '@/hooks/use-toast';
import { AccountFormFields } from './account-form-fields';
import {
  createAccountFormSchema,
  type AccountFormData,
  type AccountFormInput,
} from './account-form-schema';

interface AccountFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editId?: string | null;
}

type AccountPayload = {
  name: string;
  type: Account['type'];
  liquidity: AccountLiquidity;
  user_ids: string[];
  recoveryManagerId?: string | undefined;
  relinquishManagement?: boolean | undefined;
  isDefault: boolean;
};

function AccountFormModal({ isOpen, onClose, editId }: Readonly<AccountFormModalProps>) {
  const financialCommand = useFinancialCommand();

  const router = useRouter();
  const t = useTranslations('Accounts.FormModal');
  const tStatus = useTranslations('FormStatus');
  const tContent = useTranslations('Accounts.Content');
  const locale = useLocale();
  const { currentUser, groupUsers, groupId, shouldDisableUserField, defaultFormUserId } =
    useEntityFormPermissions();

  const storeAccounts = useAccounts();
  const addAccount = useReferenceDataStore((state) => state.addAccount);
  const updateAccount = useReferenceDataStore((state) => state.updateAccount);
  const removeAccount = useReferenceDataStore((state) => state.removeAccount);

  const isEditMode = Boolean(editId);
  const title = isEditMode ? t('title.edit') : t('title.create');

  const accountSchema = useMemo(
    () => createAccountFormSchema(t('validation.nameRequired'), t('validation.userRequired')),
    [t]
  );

  const createDefaults = useMemo(
    (): AccountFormData => ({
      name: '',
      type: 'payroll',
      liquidity: 'spendable',
      user_ids: [defaultFormUserId || currentUser.id],
      isDefault: false,
    }),
    [defaultFormUserId, currentUser.id]
  );

  const getEditValuesSync = useCallback(
    (id: string): AccountFormData | undefined => {
      const account = storeAccounts.find((acc) => acc.id === id);
      if (!account) return undefined;
      return {
        name: account.name,
        type: account.type,
        liquidity: resolveAccountLiquidity(account),
        user_ids: account.user_ids,
        isDefault: currentUser.default_account_id === account.id,
      };
    },
    [storeAccounts, currentUser]
  );

  const { resetValues } = useEntityFormRowReset({
    editId,
    createValues: createDefaults,
    getEditValuesSync,
  });

  const deleteMessage = useMemo(() => {
    if (!editId) return tContent('dialogs.delete.messageFallback');
    const account = storeAccounts.find((acc) => acc.id === editId);
    return account
      ? tContent('dialogs.delete.message', { name: account.name })
      : tContent('dialogs.delete.messageFallback');
  }, [editId, storeAccounts, tContent]);

  const buildPayload = useCallback(
    (data: AccountFormData): AccountPayload => ({
      name: data.name,
      type: data.type,
      liquidity: data.liquidity,
      user_ids: data.user_ids,
      recoveryManagerId: data.recoveryManagerId,
      relinquishManagement: data.relinquishManagement,
      isDefault: data.isDefault,
    }),
    []
  );

  const applyCreateOptimistic = useCallback(
    (payload: AccountPayload) => {
      const tempId = getTempId('temp-account');
      const now = new Date().toISOString();
      const optimisticAccount: Account = {
        id: tempId,
        created_at: now,
        updated_at: now,
        name: payload.name,
        type: payload.type,
        liquidity: payload.liquidity,
        user_ids: payload.user_ids,
        group_id: groupId,
      };
      addAccount(optimisticAccount);
      return tempId;
    },
    [addAccount, groupId]
  );

  const commitCreate = useCallback(
    (handle: string | { originalAccount: Account; id: string }, result: Account) => {
      if (typeof handle !== 'string') return;
      removeAccount(handle);
      addAccount(result);
    },
    [addAccount, removeAccount]
  );

  const rollbackCreate = useCallback(
    (handle: string | { originalAccount: Account; id: string }) => {
      if (typeof handle !== 'string') return;
      removeAccount(handle);
    },
    [removeAccount]
  );

  const applyUpdateOptimistic = useCallback(
    (id: string, payload: AccountPayload) => {
      const originalAccount = storeAccounts.find((acc) => acc.id === id);
      if (!originalAccount) {
        throw new Error(t('errors.notFound'));
      }
      updateAccount(id, {
        name: payload.name,
        type: payload.type,
        liquidity: payload.liquidity,
        user_ids: payload.user_ids,
      });
      return { originalAccount, id };
    },
    [storeAccounts, t, updateAccount]
  );

  const commitUpdate = useCallback(
    (handle: string | { originalAccount: Account; id: string }, result: Account) => {
      if (typeof handle === 'string') return;
      updateAccount(result.id, result);
    },
    [updateAccount]
  );

  const rollbackUpdate = useCallback(
    (handle: string | { originalAccount: Account; id: string }) => {
      if (typeof handle === 'string') return;
      updateAccount(handle.id, handle.originalAccount);
    },
    [updateAccount]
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
    AccountFormData,
    AccountPayload,
    Account,
    string | { originalAccount: Account; id: string },
    AccountFormInput
  >({
    refreshAfterUncertain: () => router.refresh(),
    submissionKey: 'account',
    operationKinds: { create: 'createAccountAction', update: 'updateAccountAction' },
    isEditMode,
    editId,
    onClose,
    buildPayload,
    createAction: (payload, operationId) =>
      createAccountAction(
        {
          id: operationId ?? crypto.randomUUID(),
          name: payload.name,
          type: payload.type,
          liquidity: payload.liquidity,
          user_ids: payload.user_ids,
          group_id: groupId,
        },
        payload.isDefault,
        locale,
        operationId
      ),
    updateAction: (id, payload, operationId) =>
      updateAccountAction(
        id,
        {
          name: payload.name,
          type: payload.type,
          liquidity: payload.liquidity,
          user_ids: payload.user_ids,
          ...(payload.recoveryManagerId && payload.recoveryManagerId !== 'none'
            ? { recoveryManagerId: payload.recoveryManagerId }
            : {}),
          ...(payload.relinquishManagement ? { relinquishManagement: true } : {}),
        },
        payload.isDefault,
        locale,
        operationId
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
    const account = storeAccounts.find((acc) => acc.id === editId);
    if (!account) return;

    let rejected = false;
    try {
      const result = await financialCommand(
        'deleteAccountAction',
        [account.id, locale],
        (operationId, args) => deleteAccountAction(...args, operationId)
      );
      if (result.error) {
        rejected = true;
        toast({
          title: t('toast.errorTitle'),
          description: result.errorCode === 'OUTCOME_UNKNOWN' ? tStatus('pending') : result.error,
          variant: 'destructive',
        });
        return result.errorCode === 'OUTCOME_UNKNOWN'
          ? { status: 'uncertain' as const }
          : { status: 'rejected' as const };
      }
      removeAccount(account.id);
      toast({
        title: t('toast.deletedTitle'),
        description: t('toast.deletedDescription'),
        variant: 'success',
      });
    } catch {
      if (!rejected)
        toast({
          title: t('toast.errorTitle'),
          description: tStatus('pending'),
          variant: 'destructive',
        });
      return { status: 'uncertain' as const };
    }
  }, [editId, financialCommand, locale, removeAccount, storeAccounts, t, tStatus]);

  const verifyDelete = useCallback(async () => {
    if (!editId) return { status: 'uncertain' as const };
    const result = await financialCommand.verify<boolean>('deleteAccountAction', [editId, locale]);
    if (result.status !== 'committed') return { status: 'uncertain' as const };
    if (result.result.error || !result.result.data) return { status: 'rejected' as const };
    removeAccount(editId);
    toast({
      title: t('toast.deletedTitle'),
      description: t('toast.deletedDescription'),
      variant: 'success',
    });
    return { status: 'confirmed' as const };
  }, [editId, financialCommand, locale, removeAccount, t]);

  return (
    <EntityFormModal<AccountFormInput, AccountFormData>
      isOpen={isOpen}
      protectUnsavedChanges
      onClose={onClose}
      title={title}
      schema={accountSchema}
      defaultValues={createDefaults}
      resetValues={resetValues ?? createDefaults}
      loadFailed={isEditMode && !resetValues}
      onRetryLoad={() => router.refresh()}
      {...(isEditMode && editId
        ? {
            deletion: {
              enabled: true,
              title: tContent('dialogs.delete.title'),
              message: deleteMessage,
              confirmText: tContent('dialogs.delete.confirm'),
              cancelText: tContent('dialogs.delete.cancel'),
              onDelete: handleDelete,
              onVerify: verifyDelete,
              testId: 'account-form-delete',
            },
          }
        : {})}
      onSubmit={handleSubmit}
      footer={(_, isSubmitting, { requestClose }) => (
        <EntityFormFooter
          isSubmitting={isSubmitting}
          submitLabel={isEditMode ? t('buttons.update') : t('buttons.create')}
          onCancel={requestClose}
        />
      )}
    >
      {(form) => (
        <AccountFormFields
          form={form}
          isEditMode={isEditMode}
          canRecover={currentUser.role === 'admin'}
          groupUsers={groupUsers}
          currentUserId={currentUser.id}
          shouldDisableUserField={shouldDisableUserField}
          isSubmitting={form.formState.isSubmitting}
        />
      )}
    </EntityFormModal>
  );
}

export default AccountFormModal;
