import type { Transaction } from '@/lib/types';

/** Direction describes the visible ledger leg, never a transfer's impact on group cash flow. */
export function transactionRowPresentation(transaction: Transaction, selectedAccountId?: string) {
  const memberDirection = transaction.member_transfer_direction;
  const isMemberTransfer = Boolean(memberDirection || transaction.member_transfer_recipient_id);
  const isBetweenAccounts = transaction.type === 'transfer' && !memberDirection;
  const outgoing =
    memberDirection === 'sent' ||
    (!memberDirection &&
      (transaction.type === 'expense' ||
        (isBetweenAccounts && selectedAccountId === transaction.account_id)));
  const signedAmount = (outgoing ? -1 : 1) * Math.abs(transaction.amount);
  const prefix =
    isBetweenAccounts && (!selectedAccountId || selectedAccountId === 'all')
      ? '↔'
      : !outgoing && signedAmount > 0
        ? '+'
        : null;

  return {
    isMemberTransfer,
    signedAmount,
    prefix,
    tone: transaction.type === 'transfer' ? ('neutral' as const) : transaction.type,
  };
}
