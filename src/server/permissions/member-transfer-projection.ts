import type { Transaction } from '@/lib/types';

/** Call only after scoped selection of a currently owned leg. No counterparty
 * identifiers, account fields or descriptions cross the member boundary. */
export function projectMemberTransfer(transaction: Transaction, viewerId: string): Transaction {
  if (!transaction.member_transfer_recipient_id) return transaction;
  const incoming = transaction.member_transfer_recipient_id === viewerId;
  return {
    id: transaction.id,
    type: 'transfer',
    description: 'Trasferimento tra membri',
    amount: transaction.amount,
    category: transaction.category,
    date: transaction.date,
    created_at: transaction.created_at,
    updated_at: transaction.updated_at,
    user_id: viewerId,
    account_id: incoming ? '' : transaction.account_id,
    to_account_id: incoming ? (transaction.to_account_id ?? null) : null,
    member_transfer_direction: incoming ? 'received' : 'sent',
  };
}
