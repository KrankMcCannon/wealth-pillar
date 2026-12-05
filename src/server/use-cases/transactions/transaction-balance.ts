import { performanceStage } from '@/server/db/performance-trace';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';
import type { DbExecutor } from '@/server/repositories/db-executor';
import { computeExactBalanceDeltas } from './transaction-balance-delta.core';

export type BalanceAdjustableRow = {
  amount: string | number | null;
  type: string | null;
  account_id: string | null;
  to_account_id?: string | null;
};

export async function applyTransactionBalanceAdjustments(
  transaction: BalanceAdjustableRow,
  multiplier: number,
  executor: DbExecutor
): Promise<void> {
  const deltas = computeExactBalanceDeltas(transaction, multiplier);
  await applyBalanceDeltas(deltas, executor);
}

/** Apply the net change, acquiring all affected account row locks in one stable order. */
export async function applyTransactionBalanceUpdate(
  before: BalanceAdjustableRow,
  after: BalanceAdjustableRow,
  executor: DbExecutor
): Promise<void> {
  const deltas = computeExactBalanceDeltas(before, -1);
  for (const [id, delta] of computeExactBalanceDeltas(after, 1)) {
    deltas.set(id, (deltas.get(id) ?? BigInt(0)) + delta);
  }
  await applyBalanceDeltas(deltas, executor);
}

function orderedNonzeroWrites(deltas: Map<string, bigint>) {
  return [...deltas]
    .filter(([, delta]) => delta !== BigInt(0))
    .sort(([a], [b]) => a.localeCompare(b));
}

export async function applyBalanceDeltas(deltas: Map<string, bigint>, executor: DbExecutor) {
  for (const [accountId, delta] of orderedNonzeroWrites(deltas)) {
    await TransactionsRepository.updateAccountBalance(accountId, delta, executor);
  }
}

/** Creation receipts don't need a second round-trip for every row already written. */
export async function applyCreatedTransactionBalances(
  transaction: BalanceAdjustableRow,
  executor: DbExecutor
) {
  const writes = orderedNonzeroWrites(computeExactBalanceDeltas(transaction, 1));
  const updated = await performanceStage('tx.balance-write', async () => {
    const rows = [];
    // Preserve the deterministic row-lock order, including for two-leg transfers.
    for (const [accountId, delta] of writes) {
      const row = await TransactionsRepository.updateAccountBalanceReturningState(
        accountId,
        delta,
        executor
      );
      if (row) rows.push(row);
    }
    return rows;
  });

  // Preserve the existing receipt shape for referenced accounts with no write,
  // such as a net zero delta. Never fake an UPDATE to make them appear in RETURNING.
  const updatedIds = new Set(updated.map(({ id }) => id));
  const unreturned = [transaction.account_id, transaction.to_account_id].filter(
    (id): id is string => Boolean(id && !updatedIds.has(id))
  );
  const state: Awaited<ReturnType<typeof TransactionsRepository.getAccountBalanceState>> =
    unreturned.length
      ? await performanceStage('tx.balance-read', () =>
          TransactionsRepository.getAccountBalanceState(unreturned, executor)
        )
      : { accountBalances: {}, accountBalanceVersions: {} };
  for (const { id, balance, version } of updated) {
    state.accountBalances[id] = Number(balance);
    state.accountBalanceVersions[id] = version;
  }
  return state;
}
