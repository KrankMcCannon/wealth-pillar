import { clerkIdentityHash } from './clerk-identity-lock';
import { sql } from 'drizzle-orm';
import { transactionContext } from '@/server/db/transaction-context';
import { financialTransaction } from '@/server/repositories/db-executor';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { invalidateAccountCaches } from '@/lib/utils/cache-utils';
import { UsersRepository } from '@/server/repositories/users.repository';
import { cached } from '@/lib/cache';
import { cacheOptions } from '@/lib/cache/config';
import { userCacheKeys } from '@/lib/cache/keys';
import { invalidateUserCaches } from '@/lib/utils/cache-utils';
import { serialize } from '@/lib/utils/serializer';
import { isValidEmail } from '@/lib/utils/validation-utils';
import { initialsFromName } from '@/lib/utils/string-formatter';
import type { Database } from '@/lib/types/database.types';

type User = Database['public']['Tables']['users']['Row'];
type UserInsert = Database['public']['Tables']['users']['Insert'];

export async function getUserByIdUseCase(userId: string): Promise<User | null> {
  const getCachedUser = cached(
    async () => await UsersRepository.findById(userId),
    userCacheKeys.byId(userId),
    cacheOptions.user(userId)
  );
  const user = await getCachedUser();
  return user ? (serialize(user) as unknown as User) : null;
}

export async function getUserByClerkIdUseCase(clerkId: string): Promise<User | null> {
  if (transactionContext.getStore()) {
    const user = await UsersRepository.findByClerkId(clerkId);
    return user ? (serialize(user) as unknown as User) : null;
  }
  const getCachedUser = cached(
    async () => await UsersRepository.findByClerkId(clerkId),
    userCacheKeys.byClerkId(clerkId),
    cacheOptions.userByClerk(clerkId)
  );
  const user = await getCachedUser();
  return user ? (serialize(user) as unknown as User) : null;
}

/**
 * Idempotent identity stub for Clerk user.created webhook (group_id remains null until onboarding).
 */
export async function ensureClerkIdentityStubUseCase(params: {
  clerkId: string;
  email: string;
  name: string;
}): Promise<User | null> {
  const clerkId = params.clerkId.trim();
  const email = params.email.trim().toLowerCase();
  const name = params.name.trim() || email;

  if (!clerkId || !email) {
    return null;
  }

  const existing = await UsersRepository.findByClerkId(clerkId);
  if (existing) {
    return serialize(existing) as unknown as User;
  }

  const emailOwner = await UsersRepository.findByEmail(email);
  if (emailOwner) {
    console.warn(JSON.stringify({ event: 'clerk.identity.email_conflict' }));
    return null;
  }

  const user = await createUserUseCase({
    id: crypto.randomUUID(),
    clerk_id: clerkId,
    email,
    name,
    avatar: initialsFromName(name),
    theme_color: '#6366F1',
    role: 'member',
  });

  if (!user) {
    return null;
  }

  invalidateUserCaches({ userId: user.id, clerkId, groupId: user.group_id });

  return user;
}

export async function createUserUseCase(data: UserInsert): Promise<User> {
  const userInsert = {
    ...data,
    created_at: data.created_at ? new Date(data.created_at) : undefined,
    updated_at: data.updated_at ? new Date(data.updated_at) : undefined,
  };
  const user = await financialTransaction(async (tx) => {
    if (userInsert.clerk_id) {
      const hash = clerkIdentityHash(userInsert.clerk_id);
      await UsersRepository.lockIdentity(hash, tx);
      if (await UsersRepository.isRetiredIdentity(hash, tx)) throw new Error('IDENTITY_RETIRED');
    }
    return UsersRepository.create(userInsert);
  });
  if (!user) throw new Error('Failed to create user');

  invalidateUserCaches({ userId: user.id, clerkId: user.clerk_id, groupId: user.group_id });

  return serialize(user) as unknown as User;
}

export async function updateUserUseCase(userId: string, data: Partial<UserInsert>): Promise<User> {
  const previous = data.group_id !== undefined ? await UsersRepository.findById(userId) : null;
  const userUpdate = {
    ...data,
    created_at: data.created_at ? new Date(data.created_at) : undefined,
    updated_at: data.updated_at ? new Date(data.updated_at) : undefined,
  };
  const user = await UsersRepository.update(userId, userUpdate);
  if (!user) throw new Error('Failed to update user');

  invalidateUserCaches({
    userId,
    clerkId: user.clerk_id,
    groupId: user.group_id,
    previousGroupId: previous?.group_id,
  });

  return serialize(user) as unknown as User;
}

export async function deleteUserUseCase(userId: string): Promise<void> {
  await financialTransaction(async (tx) => {
    const initial = await UsersRepository.findById(userId, tx);
    if (!initial || initial.deleted_at) return;
    const hash = clerkIdentityHash(initial.clerk_id ?? 'local:' + initial.id);
    await UsersRepository.lockIdentity(hash, tx);
    if (initial.group_id) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${'financial-commands:' + initial.group_id}::text,0::bigint))`
      );
    }
    const user = await UsersRepository.lockById(userId, tx);
    if (!user || user.deleted_at) return;
    if (user.group_id !== initial.group_id || user.clerk_id !== initial.clerk_id)
      throw new Error('IDENTITY_CHANGED');
    const accounts = await AccountsRepository.findAllForMember(userId, tx);
    await UsersRepository.retireIdentity(userId, user.group_id, hash, user.name, tx);
    for (const account of accounts)
      invalidateAccountCaches({
        accountId: account.id,
        groupId: account.group_id,
        userIds: account.user_ids,
      });
    invalidateUserCaches({ userId, clerkId: user.clerk_id, groupId: user.group_id });
  });
}

export async function getUserByEmailUseCase(email: string): Promise<User | null> {
  const user = await UsersRepository.findByEmail(email);
  return user ? (serialize(user) as unknown as User) : null;
}

export async function getUsersByGroupUseCase(groupId: string): Promise<User[]> {
  const getCachedUsers = cached(
    async () => await UsersRepository.findByGroupId(groupId),
    userCacheKeys.byGroup(groupId),
    cacheOptions.groupUsers(groupId)
  );
  const users = await getCachedUsers();
  return serialize(users || []) as unknown as User[];
}

export async function getUserGroupIdUseCase(userId: string): Promise<string> {
  const user = await getUserByIdUseCase(userId);
  if (!user?.group_id) throw new Error('User group not found');
  return user.group_id;
}

export async function setUserDefaultAccountUseCase(
  userId: string,
  accountId: string | null
): Promise<User> {
  return await updateUserUseCase(userId, { default_account_id: accountId });
}

export async function updateUserProfileUseCase(
  userId: string,
  updates: { name?: string | undefined; email?: string | undefined }
): Promise<User> {
  if (!userId?.trim()) throw new Error('User ID is required');
  if (!updates || Object.keys(updates).length === 0) {
    throw new Error('At least one field (name or email) must be provided');
  }

  const updateData: Partial<UserInsert> = {};

  if (updates.name !== undefined) {
    if (updates.name.trim() === '') throw new Error('Name cannot be empty');
    if (updates.name.length > 100) throw new Error('Name must be 100 characters or less');
    updateData.name = updates.name.trim();
  }

  if (updates.email !== undefined) {
    if (!isValidEmail(updates.email)) throw new Error('Invalid email format');
    const emailLower = updates.email.toLowerCase();
    const existingUser = await UsersRepository.findByEmail(emailLower);
    if (existingUser && existingUser.id !== userId) {
      throw new Error('Email is already in use');
    }
    updateData.email = emailLower;
  }

  return await updateUserUseCase(userId, updateData);
}
