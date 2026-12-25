import { projectMemberTransfer } from '@/server/permissions/member-transfer-projection';
import { CategoriesRepository } from '@/server/repositories/categories.repository';
import { cached } from '@/lib/cache';
import { CACHE_TAGS, cacheOptions, CACHE_TTL } from '@/lib/cache/config';
import { transactionCacheKeys } from '@/lib/cache/keys';
import { cacheLife, cacheTag } from 'next/cache';
import { serialize } from '@/lib/utils/serializer';
import {
  TransactionsRepository,
  type TransactionScope,
} from '@/server/repositories/transactions.repository';
import type { TransactionFilterOptions } from '@/server/repositories/transactions.repository';
import type { FinancialLedgerRow } from '@/server/ledger/aggregate';
import type { Transaction } from '@/lib/types';
import { db } from '@/server/db/drizzle';
import { transactions } from '@/server/db/schema';
import { count, eq } from 'drizzle-orm';

export async function getFinancialLedgerUseCase(
  groupId: string,
  startDate: Date,
  endDate: Date
): Promise<FinancialLedgerRow[]> {
  return TransactionsRepository.aggregateByGroup(groupId, { startDate, endDate });
}

export async function getTransactionsByGroupUseCase(
  groupId: string,
  options?: TransactionFilterOptions
): Promise<{ data: Transaction[]; total: number; hasMore: boolean }> {
  'use cache';
  cacheLife('minutes');
  cacheTag(CACHE_TAGS.TRANSACTIONS);
  cacheTag(`group:${groupId}:transactions`);

  if (!groupId?.trim()) throw new Error('Group ID is required');

  const result = await TransactionsRepository.getByGroup(groupId, options);

  return {
    data: serialize(
      result.data.map((t: (typeof result.data)[number]) => {
        const row = { ...t, amount: Number(t.amount) } as Transaction;
        return options?.memberViewerId ? projectMemberTransfer(row, options.memberViewerId) : row;
      })
    ) as Transaction[],
    total: result.total,
    hasMore: result.hasMore,
  };
}

export async function getTransactionsByUserUseCase(
  userId: string,
  options?: TransactionFilterOptions
): Promise<Transaction[]> {
  if (!userId?.trim()) throw new Error('User ID is required');

  const result = await TransactionsRepository.getByUser(userId, options);
  return serialize(
    result.data.map((t: (typeof result.data)[number]) => ({ ...t, amount: Number(t.amount) }))
  ) as Transaction[];
}

export async function getTransactionCountByUserUseCase(userId: string): Promise<number> {
  if (!userId?.trim()) throw new Error('User ID is required');

  const result = await db
    .select({ value: count() })
    .from(transactions)
    .where(eq(transactions.user_id, userId));
  return result[0]?.value ?? 0;
}

export async function getTransactionsByAccountUseCase(accountId: string): Promise<Transaction[]> {
  if (!accountId?.trim()) throw new Error('Account ID is required');

  const getCachedTransactions = cached(
    async () => {
      const data = await TransactionsRepository.getByAccount(accountId);
      return serialize(data.map((t) => ({ ...t, amount: Number(t.amount) }))) as Transaction[];
    },
    transactionCacheKeys.byAccount(accountId),
    cacheOptions.transactionsByAccount(accountId)
  );

  return getCachedTransactions();
}

export async function getUsedCategoryKeysByGroupUseCase(groupId: string): Promise<string[]> {
  if (!groupId?.trim()) throw new Error('Group ID is required');

  const getCachedKeys = cached(
    async () => CategoriesRepository.usedKeys(groupId),
    [`group:${groupId}:used-category-keys`],
    {
      revalidate: CACHE_TTL.TRANSACTION,
      tags: [
        CACHE_TAGS.TRANSACTIONS,
        `group:${groupId}:transactions`,
        `group:${groupId}:budgets`,
        `group:${groupId}:recurring`,
        `group:${groupId}:categories`,
      ],
    }
  );

  return getCachedKeys();
}

export async function getTransactionByIdUseCase(
  transactionId: string,
  scope?: TransactionScope,
  fresh = false
): Promise<Transaction> {
  if (!transactionId?.trim()) throw new Error('Transaction ID is required');

  if (fresh) {
    const transaction = await TransactionsRepository.getById(transactionId, scope);
    if (!transaction) throw new Error('Transaction not found');
    return serialize({ ...transaction, amount: Number(transaction.amount) }) as Transaction;
  }

  const cacheKey = [
    'transaction',
    'id',
    transactionId,
    'group',
    scope?.groupId ?? 'all',
    'user',
    scope?.userId ?? 'all',
  ];

  const getCachedTransaction = cached(
    async () => {
      const transaction = await TransactionsRepository.getById(transactionId, scope);
      if (!transaction) throw new Error('Transaction not found');
      return serialize({ ...transaction, amount: Number(transaction.amount) }) as Transaction;
    },
    cacheKey,
    {
      revalidate: 120,
      tags: [
        CACHE_TAGS.TRANSACTIONS,
        `transaction:${transactionId}`,
        ...(scope?.groupId ? [`group:${scope.groupId}:transactions`] : []),
      ],
    }
  );

  return getCachedTransaction();
}
