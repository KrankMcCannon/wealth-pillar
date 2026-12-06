import type { Account, User } from '@/lib/types';

export function getDefaultAccountIdForUser(
  userId: string,
  accounts: Account[],
  groupUsers: User[]
): string {
  if (!userId) return accounts[0]?.id ?? '';

  const user = groupUsers.find((u) => u.id === userId);
  if (user?.default_account_id) {
    const defaultAccount = accounts.find(
      (acc) => acc.id === user.default_account_id && acc.user_ids.includes(userId)
    );
    if (defaultAccount) return defaultAccount.id;
  }

  const userAccounts = accounts.filter((acc) => acc.user_ids.includes(userId));
  if (userAccounts.length > 0) return userAccounts[0]?.id ?? '';

  return accounts[0]?.id ?? '';
}

export function defaultAccountUserId(
  isDefault: boolean,
  ownerIds: string[],
  currentUserId: string
): string | undefined {
  if (!isDefault || ownerIds.length === 0) return undefined;
  if (ownerIds.includes(currentUserId)) return currentUserId;
  return ownerIds.length === 1 ? ownerIds[0] : undefined;
}

/**
 * When the chosen owners still share the selected account, keep the draft as-is.
 * The owner's default is only a suggestion among authorized choices.
 */
export function resolveScopedDraftAccount(
  selectedAccountId: string | undefined,
  ownerIds: readonly string[] | undefined,
  eligibleAccounts: readonly Pick<Account, 'id'>[],
  users: readonly { id: string; default_account_id?: string | null }[]
): string {
  if (!ownerIds?.length) return '';
  const isEligible = (id: string | null | undefined) =>
    !!id && eligibleAccounts.some((account) => account.id === id);
  if (selectedAccountId && isEligible(selectedAccountId)) return selectedAccountId;
  const preferred =
    ownerIds.length === 1
      ? users.find((user) => user.id === ownerIds[0])?.default_account_id
      : null;
  return (preferred && isEligible(preferred) ? preferred : eligibleAccounts[0]?.id) ?? '';
}
