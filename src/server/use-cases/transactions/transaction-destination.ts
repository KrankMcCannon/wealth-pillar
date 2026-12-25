import type { TransactionType } from '@/lib/types';

/** Resolve the destination from the final transaction type while holding the row lock. */
export function resolveTransactionDestination(
  type: TransactionType,
  accountId: string,
  destination: string | null | undefined
): string | null {
  if (type !== 'transfer') return null;
  if (!destination) throw new Error('Destination account is required for transfers');
  if (destination === accountId)
    throw new Error('Source and destination accounts must be different');
  return destination;
}
