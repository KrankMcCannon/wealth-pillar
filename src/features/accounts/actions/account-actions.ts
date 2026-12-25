'use server';

import { runDurableAction } from '@/lib/server-action/run-durable-action';
import { financialTransaction } from '@/server/repositories/db-executor';

import { getTranslations } from 'next-intl/server';
import { runAuthorizedMutation } from '@/lib/server-action/run-authorized-mutation';
import { getCurrentUser } from '@/lib/auth/cached-auth';
import {
  createAccountUseCase,
  updateAccountUseCase,
  deleteAccountUseCase,
  recalculateAccountBalanceUseCase,
  type CreateAccountInput,
  type UpdateAccountInput,
} from '@/server/use-cases/accounts/account.use-cases';
import { setUserDefaultAccountUseCase } from '@/server/use-cases/users/user.use-cases';
import type { ServiceResult } from '@/lib/types/service-result';
import { Account } from '@/lib/types';
import { defaultAccountUserId } from '@/features/accounts/utils/default-account-id';
import { AccessScope } from '@/lib/permissions/access-scope';
import { FinancialResourcePolicy } from '@/server/permissions/financial-resource-policy';
import { defaultLiquidityForType } from '@/lib/utils/account-classification';

class AccountActionRejected extends Error {
  constructor(readonly result: ServiceResult<unknown>) {
    super('Account action rejected');
  }
}

/** Keep authorization locks through the write even when durable operations are disabled. */
async function runAccountAction<T>(
  kind: string,
  payload: unknown,
  operationId: string | undefined,
  execute: () => Promise<ServiceResult<T>>
): Promise<ServiceResult<T>> {
  return runDurableAction(kind, payload, operationId, async () => {
    try {
      return await financialTransaction(async () => {
        const actor = await getCurrentUser();
        if (actor?.group_id) await new FinancialResourcePolicy(actor).lockActor();
        const result = await execute();
        if (result.error) throw new AccountActionRejected(result);
        return result;
      });
    } catch (error) {
      if (error instanceof AccountActionRejected) return error.result as ServiceResult<T>;
      throw error;
    }
  });
}

export type { ServiceResult } from '@/lib/types/service-result';

async function getAccountsActionTranslator(locale?: string) {
  if (locale) {
    return getTranslations({ locale, namespace: 'Accounts.Actions' });
  }
  return getTranslations('Accounts.Actions');
}

/**
 * Creates a new account
 */
export async function createAccountAction(
  input: CreateAccountInput,
  isDefault: boolean = false,
  locale?: string,
  operationId?: string
): Promise<ServiceResult<Account>> {
  return runAccountAction(
    'createAccountAction',
    [input, isDefault, locale],
    operationId,
    async () => {
      let t: Awaited<ReturnType<typeof getTranslations>> | null = null;
      try {
        t = await getAccountsActionTranslator(locale);
        const currentUser = await getCurrentUser();
        if (!currentUser) {
          return { data: null, error: t('errors.unauthenticated') };
        }

        if (!input.name?.trim()) return { data: null, error: t('errors.nameRequired') };
        if (!input.type) return { data: null, error: t('errors.typeRequired') };
        if (!input.group_id) return { data: null, error: t('errors.groupRequired') };
        if (!input.user_ids?.length) return { data: null, error: t('errors.userRequired') };

        const policy = new FinancialResourcePolicy(currentUser);
        policy.assertGroup(input.group_id);
        if (!AccessScope.for(currentUser).isAdmin && !input.user_ids.includes(currentUser.id))
          return { data: null, error: t('errors.noPermissionUpdate') };
        await policy.assertGroupMembers(input.user_ids);
        const account = await createAccountUseCase({ ...input, group_id: policy.groupId });

        const defaultUserId = defaultAccountUserId(isDefault, input.user_ids, currentUser.id);
        if (defaultUserId) await setUserDefaultAccountUseCase(defaultUserId, account.id);

        return { data: account, error: null };
      } catch (error) {
        return {
          data: null,
          error:
            error instanceof Error
              ? error.message
              : (t?.('errors.createFailed') ?? 'Failed to create account'),
        };
      }
    }
  );
}

/**
 * Updates an existing account
 */
export async function updateAccountAction(
  accountId: string,
  input: UpdateAccountInput,
  isDefault: boolean = false,
  locale?: string,
  operationId?: string
): Promise<ServiceResult<Account>> {
  return runAccountAction(
    'updateAccountAction',
    [accountId, input, isDefault, locale],
    operationId,
    async () => {
      let t: Awaited<ReturnType<typeof getTranslations>> | null = null;
      try {
        t = await getAccountsActionTranslator(locale);
        const currentUser = await getCurrentUser();
        if (!currentUser) {
          return { data: null, error: t('errors.unauthenticated') };
        }

        const policy = new FinancialResourcePolicy(currentUser);
        const management = await policy.assertAccountManagement(
          accountId,
          Boolean(input.recoveryManagerId)
        );
        if (!management) return { data: null, error: t('errors.noPermissionUpdate') };
        const existingAccount = management.account;

        if (input.name !== undefined && input.name.trim() === '')
          return { data: null, error: t('errors.nameEmpty') };
        if (input.user_ids?.length === 0 && !input.recoveryManagerId)
          return { data: null, error: t('errors.userRequired') };

        if ('group_id' in input) policy.assertGroup(input.group_id);
        if (input.recoveryManagerId && management.managers.length)
          return { data: null, error: t('errors.noPermissionUpdate') };
        if (
          input.recoveryManagerId &&
          ((input.name !== undefined && input.name !== existingAccount.name) ||
            (input.type !== undefined && input.type !== existingAccount.type) ||
            (input.liquidity !== undefined &&
              input.liquidity !==
                (existingAccount.liquidity ?? defaultLiquidityForType(existingAccount.type))) ||
            (input.user_ids !== undefined &&
              (input.user_ids.length !== existingAccount.user_ids.length ||
                input.user_ids.some((id) => !existingAccount.user_ids.includes(id)))))
        )
          return { data: null, error: t('errors.noPermissionUpdate') };
        if (
          input.relinquishManagement &&
          (input.recoveryManagerId || !management.managers.includes(currentUser.id))
        )
          return { data: null, error: t('errors.noPermissionUpdate') };
        if (input.user_ids) await policy.assertGroupMembers(input.user_ids);
        if (input.recoveryManagerId) await policy.assertGroupMembers([input.recoveryManagerId]);
        const userIds = input.recoveryManagerId
          ? [...new Set([...(input.user_ids ?? existingAccount.user_ids), input.recoveryManagerId])]
          : input.user_ids;
        let managers = input.recoveryManagerId
          ? [input.recoveryManagerId]
          : input.user_ids === undefined
            ? undefined
            : management.managers.length
              ? input.user_ids.filter(
                  (id) => management.managers.includes(id) || !existingAccount.user_ids.includes(id)
                )
              : undefined;
        if (input.relinquishManagement)
          managers = (managers ?? management.managers).filter((id) => id !== currentUser.id);
        const account = await updateAccountUseCase(
          accountId,
          { ...input, ...(userIds ? { user_ids: userIds } : {}) },
          managers
        );

        const defaultUserId = defaultAccountUserId(
          isDefault,
          input.user_ids ?? existingAccount.user_ids,
          currentUser.id
        );
        if (defaultUserId) await setUserDefaultAccountUseCase(defaultUserId, accountId);

        return { data: account, error: null };
      } catch (error) {
        return {
          data: null,
          error:
            error instanceof Error
              ? error.message
              : (t?.('errors.updateFailed') ?? 'Failed to update account'),
        };
      }
    }
  );
}

/**
 * Deletes an account
 */
export async function deleteAccountAction(
  accountId: string,
  locale?: string,
  operationId?: string
): Promise<ServiceResult<boolean>> {
  return runAccountAction('deleteAccountAction', [accountId, locale], operationId, async () => {
    const t = await getAccountsActionTranslator(locale);
    return runAuthorizedMutation({
      unauthenticatedError: t('errors.unauthenticated'),
      authorize: async (currentUser) => {
        const management = await new FinancialResourcePolicy(currentUser).assertAccountManagement(
          accountId
        );
        if (!management) return { data: null, error: t('errors.noPermissionDelete') };
        return null;
      },
      mutate: async () => {
        await deleteAccountUseCase(accountId);
        return true;
      },
      formatError: (error) =>
        error instanceof Error && error.message === 'ACCOUNT_BALANCE_NOT_ZERO'
          ? t('errors.archiveBalanceNotZero')
          : error instanceof Error
            ? error.message
            : t('errors.deleteFailed'),
    });
  });
}

/**
 * Rebuilds the stored account balance from all related transactions.
 */
export async function recalculateAccountBalanceAction(
  accountId: string,
  locale?: string,
  operationId?: string
): Promise<ServiceResult<Account>> {
  return runAccountAction(
    'recalculateAccountBalanceAction',
    [accountId, locale],
    operationId,
    async () => {
      const t = await getAccountsActionTranslator(locale);
      return runAuthorizedMutation({
        unauthenticatedError: t('errors.unauthenticated'),
        authorize: async (currentUser) => {
          const management = await new FinancialResourcePolicy(currentUser).assertAccountManagement(
            accountId
          );
          if (!management) return { data: null, error: t('errors.noPermissionUpdate') };
          return null;
        },
        mutate: async () => recalculateAccountBalanceUseCase(accountId),
        formatError: (error) =>
          error instanceof Error ? error.message : t('errors.recalculateFailed'),
      });
    }
  );
}
