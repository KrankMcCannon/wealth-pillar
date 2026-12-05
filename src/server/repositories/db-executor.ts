import { performanceStage, startPerformanceStage } from '@/server/db/performance-trace';
import { db } from '@/server/db/drizzle';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { schemaBundle } from '@/server/db/schema-bundle';
import { transactionContext, runCommittedEffects } from '@/server/db/transaction-context';

export type DbExecutor = PostgresJsDatabase<typeof schemaBundle>;

export function resolveDb(executor?: DbExecutor): DbExecutor {
  return executor ?? transactionContext.getStore()?.executor ?? db;
}

/** The command owns the transaction; nested command coordination reuses it. */
export async function financialTransaction<T>(
  work: (executor: DbExecutor) => Promise<T>,
  config?: Parameters<typeof db.transaction>[1]
): Promise<T> {
  const current = transactionContext.getStore();
  if (current) return work(current.executor);
  const afterCommit = new Map<string, () => void>();
  let endSettle: (() => void) | undefined;
  const result = await performanceStage('tx.total', async () => {
    try {
      return await db.transaction(
        (tx) =>
          transactionContext.run({ executor: tx, afterCommit }, async () => {
            try {
              return await work(tx);
            } finally {
              endSettle = startPerformanceStage('tx.settle');
            }
          }),
        config
      );
    } finally {
      endSettle?.();
    }
  });
  const endEffects = startPerformanceStage('tx.after-commit');
  try {
    runCommittedEffects(afterCommit);
  } finally {
    endEffects();
  }
  return result;
}

/** A projection must not silently inherit a weaker isolation level. */
export function consistentFinancialRead<T>(work: (executor: DbExecutor) => Promise<T>) {
  if (transactionContext.getStore()) throw new Error('CONSISTENT_READ_REQUIRES_OWN_TRANSACTION');
  return db.transaction(work, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}
