import type { Account } from '@/lib/types';

export const EXCLUDED_IMPORT_PRODUCT = '__exclude__';

/** Do not substitute a different account or treat an unassigned product as intentionally excluded. */
export function resolveImportAccount(
  accounts: readonly Pick<Account, 'id' | 'user_ids'>[],
  userId: string | undefined,
  accountId: string | undefined
) {
  if (accountId === EXCLUDED_IMPORT_PRODUCT) return 'excluded' as const;
  if (
    userId &&
    accountId &&
    accounts.some((account) => account.id === accountId && account.user_ids.includes(userId))
  ) {
    return 'mapped' as const;
  }
  return 'unassigned' as const;
}
