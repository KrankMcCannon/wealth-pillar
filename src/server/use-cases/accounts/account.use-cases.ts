import { TransactionsRepository } from '@/server/repositories/transactions.repository';
import { UsersRepository } from '@/server/repositories/users.repository';
import { invalidateUserCaches } from '@/lib/utils/cache-utils';
import { financialTransaction } from '@/server/repositories/db-executor';
import { serialize } from '@/lib/utils/serializer';
import { cached } from '@/lib/cache';
import { cacheOptions } from '@/lib/cache/config';
import { accountCacheKeys } from '@/lib/cache/keys';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import {
  validateId,
  validateRequiredString,
  validateNonEmptyArray,
} from '@/lib/utils/validation-utils';
import { invalidateAccountCaches } from '@/lib/utils/cache-utils';
import type { Account, AccountLiquidity } from '@/lib/types';
import { defaultLiquidityForType } from '@/lib/utils/account-classification';

export interface CreateAccountInput {
  id?: string;
  name: string;
  type: Account['type'];
  liquidity?: AccountLiquidity | null;
  user_ids: string[];
  group_id: string;
}

export interface UpdateAccountInput {
  name?: string;
  type?: Account['type'];
  liquidity?: AccountLiquidity | null;
  user_ids?: string[];
  recoveryManagerId?: string;
  relinquishManagement?: boolean;
}

function serializeAccountRow(account: Account): Account {
  const row = { ...account, balance: Number(account.balance) } as Account;
  const liquidity = row.liquidity ?? defaultLiquidityForType(row.type);
  return { ...row, liquidity };
}

export const getAccountByIdUseCase = async (accountId: string): Promise<Account> => {
  if (!accountId?.trim()) throw new Error('Account ID is required');

  const getCachedAccount = cached(
    async () => {
      const account = await AccountsRepository.findById(accountId);
      if (!account) return null;
      return serialize(serializeAccountRow(account));
    },
    accountCacheKeys.byId(accountId),
    cacheOptions.account(accountId)
  );

  const account = await getCachedAccount();
  if (!account) throw new Error('Account not found');
  return account;
};

export const getAccountsByUserUseCase = async (userId: string): Promise<Account[]> => {
  if (!userId?.trim()) throw new Error('User ID is required');

  const accounts = await AccountsRepository.findByUser(userId);
  return serialize(accounts.filter((a) => !a.archived_at).map(serializeAccountRow));
};

export const getAccountsByGroupUseCase = async (groupId: string): Promise<Account[]> => {
  if (!groupId?.trim()) throw new Error('Group ID is required');

  const getCachedAccounts = cached(
    async () => {
      const accounts = await AccountsRepository.findByGroup(groupId);
      return serialize(accounts.filter((a) => !a.archived_at).map(serializeAccountRow));
    },
    accountCacheKeys.byGroup(groupId),
    cacheOptions.accountsByGroup(groupId)
  );

  return getCachedAccounts();
};

export const getAccountCountByUserUseCase = async (userId: string): Promise<number> => {
  if (!userId?.trim()) throw new Error('User ID is required');

  return AccountsRepository.countByUser(userId);
};

export const accountExistsUseCase = async (accountId: string): Promise<boolean> => {
  try {
    if (!accountId?.trim()) return false;
    const account = await AccountsRepository.findById(accountId);
    return !!account;
  } catch {
    return false;
  }
};

export const createAccountUseCase = async (data: CreateAccountInput): Promise<Account> => {
  const name = validateRequiredString(data.name, 'Account name');
  if (!data.type) throw new Error('Account type is required');
  validateId(data.group_id, 'Group ID');
  validateNonEmptyArray(data.user_ids, 'user');

  const now = new Date();

  const liquidity = data.liquidity ?? defaultLiquidityForType(data.type);

  const account = await financialTransaction(async (tx) => {
    const created = await AccountsRepository.create(
      {
        ...(data.id !== undefined && { id: data.id }),
        name,
        type: data.type,
        liquidity,
        user_ids: data.user_ids,
        group_id: data.group_id,
        created_at: now,
        updated_at: now,
      },
      tx
    );
    await AccountsRepository.replaceManagers(created.id, data.group_id, data.user_ids, tx);
    return created;
  });

  if (!account) throw new Error('Failed to create account');

  invalidateAccountCaches({
    accountId: account.id,
    groupId: data.group_id,
    userIds: data.user_ids,
  });

  return serialize(serializeAccountRow(account));
};

export const updateAccountUseCase = async (
  accountId: string,
  data: UpdateAccountInput,
  managerIds?: string[]
): Promise<Account> => {
  validateId(accountId, 'Account ID');

  // Whitelist mutable fields, including for untyped Server Action payloads.
  const updatePayload: Parameters<typeof AccountsRepository.update>[1] = {};
  if (data.name !== undefined) updatePayload.name = data.name;
  if (data.type !== undefined) updatePayload.type = data.type;
  if (data.liquidity !== undefined) updatePayload.liquidity = data.liquidity;
  if (data.user_ids !== undefined) updatePayload.user_ids = data.user_ids;
  if (data.type !== undefined && data.liquidity === undefined) {
    updatePayload.liquidity = defaultLiquidityForType(data.type);
  }

  let previousIds: string[] = [];
  const account = await financialTransaction(async (tx) => {
    const previous = await AccountsRepository.findByIdForUpdate(accountId, tx);
    if (!previous || previous.archived_at) throw new Error('Account not found');
    previousIds = previous.user_ids;
    const updated = await AccountsRepository.update(accountId, updatePayload, tx);
    if (managerIds !== undefined)
      await AccountsRepository.replaceManagers(accountId, previous.group_id, managerIds, tx);
    if (data.user_ids !== undefined) {
      const cleared = await UsersRepository.clearAccountDefaults(accountId, data.user_ids, tx);
      for (const user of cleared)
        invalidateUserCaches({ userId: user.id, clerkId: user.clerk_id, groupId: user.group_id });
    }
    return updated;
  });

  if (!account) throw new Error('Failed to update account');

  invalidateAccountCaches({
    accountId,
    groupId: account.group_id ?? undefined,
    userIds: [...previousIds, ...account.user_ids],
  });

  return serialize(serializeAccountRow(account));
};

export const recalculateAccountBalanceUseCase = async (accountId: string): Promise<Account> => {
  validateId(accountId, 'Account ID');

  const account = await financialTransaction(
    async (tx) => {
      // Balance deltas UPDATE this same row. Lock before reading the ledger, using
      // READ COMMITTED so a writer that committed while we waited is included.
      // Pending ledger writes remain invisible and apply their delta after commit.
      if (!(await AccountsRepository.findByIdForUpdate(accountId, tx))) {
        throw new Error('Account not found');
      }
      const balance = await TransactionsRepository.sumBalanceByAccount(accountId, tx);
      const updated = await AccountsRepository.update(accountId, { balance }, tx);
      if (!updated) throw new Error('Failed to update account');
      return updated;
    },
    { isolationLevel: 'read committed' }
  );

  invalidateAccountCaches({
    accountId,
    groupId: account.group_id ?? undefined,
    userIds: account.user_ids,
  });

  return serialize(serializeAccountRow(account));
};

export const deleteAccountUseCase = async (accountId: string): Promise<boolean> => {
  validateId(accountId, 'Account ID');

  const account = await financialTransaction(async (tx) => {
    const current = await AccountsRepository.findByIdForUpdate(accountId, tx);
    if (!current) throw new Error('Account not found');
    if (current.archived_at) return current;
    if (current.balance == null || Number(current.balance) !== 0)
      throw new Error('ACCOUNT_BALANCE_NOT_ZERO');
    const archived = await AccountsRepository.update(accountId, { archived_at: new Date() }, tx);
    if (!archived) throw new Error('Account not found');
    const cleared = await UsersRepository.clearAccountDefaults(accountId, [], tx);
    for (const user of cleared)
      invalidateUserCaches({ userId: user.id, clerkId: user.clerk_id, groupId: user.group_id });
    await AccountsRepository.clearTransferConsent(accountId, tx);
    return archived;
  });

  invalidateAccountCaches({
    accountId,
    groupId: account.group_id,
    userIds: account.user_ids,
  });
  return true;
};
