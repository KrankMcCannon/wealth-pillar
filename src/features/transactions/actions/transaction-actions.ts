'use server';

import { performanceStage } from '@/server/db/performance-trace';

import { runDurableAction } from '@/lib/server-action/run-durable-action';

import { actionErrorMessage } from '@/lib/server-action/action-error';

import { getCurrentUser } from '@/lib/auth/cached-auth';
import { isAuthDenial, requireAuthenticatedUser } from '@/lib/permissions/action-auth';
import type { ServiceResult } from '@/lib/types/service-result';
import { createTransactionUseCase } from '@/server/use-cases/transactions/create-transaction.use-case';
import { updateTransactionUseCase } from '@/server/use-cases/transactions/update-transaction.use-case';
import { deleteTransactionUseCase } from '@/server/use-cases/transactions/delete-transaction.use-case';
import { getTransactionByIdUseCase } from '@/server/use-cases/transactions/get-transactions.use-case';
import type { CreateTransactionInput } from '@/server/use-cases/transactions/types';
import { AccessScope } from '@/lib/permissions/access-scope';
import { FinancialResourcePolicy } from '@/server/permissions/financial-resource-policy';
import { isMember } from '@/lib/utils';
import type {
  TransactionMutationResult,
  TransactionDeleteResult,
} from '@/lib/types/financial-mutation';
import type { Transaction } from '@/lib/types';
import {
  createTransactionSchema,
  updateTransactionSchema,
} from '@/lib/validation/transaction-schemas';
import {
  fetchTransactionsWindow,
  type TransactionsListQuery,
} from '@/server/use-cases/pages/transactions-page.use-case';

/**
 * Server Action: Create Transaction
 * Wraps TransactionService.createTransaction for client component usage
 * Validates permissions: members can only create transactions for themselves
 */
export async function createTransactionAction(
  input: CreateTransactionInput,
  operationId?: string
): Promise<ServiceResult<TransactionMutationResult>> {
  return runDurableAction('createTransactionAction', [input], operationId, async () => {
    try {
      const currentUser = await getCurrentUser();
      if (!currentUser) return { data: null, error: 'Non autenticato' };
      if (!input.user_id) return { data: null, error: 'User ID richiesto' };

      const parsed = createTransactionSchema.safeParse(input);
      if (!parsed.success) {
        return { data: null, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
      }

      const policy = new FinancialResourcePolicy(currentUser);
      await performanceStage('tx.authorization', () => policy.assertTransaction(parsed.data));
      const data = await createTransactionUseCase({
        ...parsed.data,
        group_id: policy.groupId,
      } as CreateTransactionInput);

      return { data, error: null };
    } catch (error) {
      return {
        data: null,
        error: actionErrorMessage(error, 'Failed to create transaction'),
      };
    }
  });
}

/**
 * Server Action: Update Transaction
 * Wraps TransactionService.updateTransaction for client component usage
 * Validates permissions: members can only update their own transactions
 */
export async function updateTransactionAction(
  id: string,
  input: Partial<CreateTransactionInput>,
  operationId?: string
): Promise<ServiceResult<TransactionMutationResult>> {
  return runDurableAction('updateTransactionAction', [id, input], operationId, async () => {
    try {
      // Authentication check (cached per request)
      const currentUser = await getCurrentUser();
      if (!currentUser) {
        return { data: null, error: 'Non autenticato. Effettua il login per continuare.' };
      }

      // Get existing transaction to verify ownership
      const policy = new FinancialResourcePolicy(currentUser);
      const repoScope = {
        groupId: policy.groupId,
        ...(!AccessScope.for(currentUser).isAdmin ? { userId: currentUser.id } : {}),
      };
      const existingTransaction = await getTransactionByIdUseCase(id, repoScope);
      if (!existingTransaction) {
        return { data: null, error: 'Movimento non trovato' };
      }
      policy.assertGroup(existingTransaction.group_id);
      if (existingTransaction.member_transfer_recipient_id)
        return { data: null, error: 'Trasferimento confermato in sola lettura' };

      // Verify transaction has a user_id
      if (!existingTransaction.user_id) {
        return {
          data: null,
          error: 'Il movimento non ha un utente assegnato',
        };
      }

      const scope = AccessScope.for(currentUser);
      if (!scope.canViewOwned(existingTransaction)) {
        return { data: null, error: 'Permesso negato' };
      }

      if (input.user_id && input.user_id !== existingTransaction.user_id) {
        if (isMember(currentUser)) {
          return { data: null, error: 'Non puoi assegnare il movimento a un altro utente' };
        }
        if (!scope.canViewUser(input.user_id)) {
          return { data: null, error: 'Permesso negato' };
        }
      }

      const parsed = updateTransactionSchema.safeParse(input);
      if (!parsed.success) {
        return { data: null, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
      }

      const updates = parsed.data as Partial<CreateTransactionInput>;
      await policy.assertTransaction(
        {
          ...existingTransaction,
          ...updates,
          group_id: updates.group_id ?? existingTransaction.group_id ?? null,
        },
        (updates.account_id === undefined ||
          updates.account_id === existingTransaction.account_id) &&
          (updates.to_account_id === undefined ||
            updates.to_account_id === existingTransaction.to_account_id)
      );
      const data = await updateTransactionUseCase(
        id,
        parsed.data as Partial<CreateTransactionInput>,
        repoScope
      );

      return { data, error: null };
    } catch (error) {
      return {
        data: null,
        error: actionErrorMessage(error, 'Failed to update transaction'),
      };
    }
  });
}

/**
 * Server Action: Delete Transaction
 * Wraps TransactionService.deleteTransaction for client component usage
 * Validates permissions: members can only delete their own transactions
 */
export async function getTransactionByIdAction(
  id: string,
  fresh = false
): Promise<ServiceResult<Transaction>> {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return { data: null, error: 'Non autenticato. Effettua il login per continuare.' };
    }

    const policy = new FinancialResourcePolicy(currentUser);
    const transaction = await getTransactionByIdUseCase(id, policy.resourceScope, fresh);
    if (!transaction) {
      return { data: null, error: 'Movimento non trovato' };
    }
    policy.assertGroup(transaction.group_id);
    if (transaction.member_transfer_recipient_id && !AccessScope.for(currentUser).isAdmin)
      return { data: null, error: 'Movimento non trovato' };

    if (
      !AccessScope.for(currentUser).isAdmin &&
      !AccessScope.for(currentUser).canViewOwned(transaction)
    ) {
      return { data: null, error: 'Permesso negato' };
    }
    if (transaction.user_id) await policy.assertUsers([transaction.user_id]);

    return { data: transaction, error: null };
  } catch (error) {
    return {
      data: null,
      error: actionErrorMessage(error, 'Failed to load transaction'),
    };
  }
}

export type LoadMoreTransactionsInput = {
  query: TransactionsListQuery;
  cursor: string;
};

export async function loadMoreTransactionsAction(input: LoadMoreTransactionsInput): Promise<
  ServiceResult<{
    transactions: Transaction[];
    hasMore: boolean;
    nextCursor?: string;
  }>
> {
  try {
    const auth = await requireAuthenticatedUser(
      'Non autenticato. Effettua il login per continuare.'
    );
    if (isAuthDenial(auth)) return auth;
    const currentUser = auth;

    const groupId = currentUser.group_id?.trim();
    if (!groupId) {
      return { data: null, error: 'Gruppo non trovato' };
    }

    const scopedQuery: TransactionsListQuery = { ...input.query, cursor: input.cursor };
    if (isMember(currentUser)) {
      scopedQuery.user = currentUser.id;
    }

    const window = await fetchTransactionsWindow(groupId, scopedQuery, currentUser);

    return { data: window, error: null };
  } catch (error) {
    return {
      data: null,
      error: actionErrorMessage(error, 'Failed to load more transactions'),
    };
  }
}

export async function deleteTransactionAction(
  id: string,
  operationId?: string
): Promise<ServiceResult<TransactionDeleteResult>> {
  return runDurableAction('deleteTransactionAction', [id], operationId, async () => {
    try {
      // Authentication check (cached per request)
      const currentUser = await getCurrentUser();
      if (!currentUser) {
        return { data: null, error: 'Non autenticato. Effettua il login per continuare.' };
      }

      // Get existing transaction to verify ownership
      const policy = new FinancialResourcePolicy(currentUser);
      const repoScope = {
        groupId: policy.groupId,
        ...(!AccessScope.for(currentUser).isAdmin ? { userId: currentUser.id } : {}),
      };
      const existingTransaction = await getTransactionByIdUseCase(id, repoScope);
      if (!existingTransaction) {
        return { data: null, error: 'Movimento non trovato' };
      }
      policy.assertGroup(existingTransaction.group_id);
      if (existingTransaction.member_transfer_recipient_id)
        return { data: null, error: 'Trasferimento confermato in sola lettura' };

      // Verify transaction has a user_id
      if (!existingTransaction.user_id) {
        return {
          data: null,
          error: 'Il movimento non ha un utente assegnato',
        };
      }

      if (!AccessScope.for(currentUser).canViewOwned(existingTransaction)) {
        return { data: null, error: 'Permesso negato' };
      }

      const data = await deleteTransactionUseCase(id, repoScope);

      return { data, error: null };
    } catch (error) {
      return {
        data: null,
        error: actionErrorMessage(error, 'Failed to delete transaction'),
      };
    }
  });
}
