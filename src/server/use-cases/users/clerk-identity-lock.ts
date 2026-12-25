import { createHash } from 'node:crypto';
import { financialTransaction } from '@/server/repositories/db-executor';
import { UsersRepository } from '@/server/repositories/users.repository';

export function clerkIdentityHash(id: string) {
  return createHash('sha256').update(id).digest('hex');
}

/** Serialize the provider read and local projection with retirement. */
export function withClerkIdentityLock<T>(
  clerkId: string,
  work: () => Promise<T>
): Promise<T | null> {
  const hash = clerkIdentityHash(clerkId);
  return financialTransaction(async (tx) => {
    await UsersRepository.lockIdentity(hash, tx);
    if (await UsersRepository.isRetiredIdentity(hash, tx)) return null;
    return work();
  });
}
