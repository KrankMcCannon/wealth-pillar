import { performanceStage, startPerformanceStage } from '@/server/db/performance-trace';
import { db } from '@/server/db/drizzle';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { schemaBundle } from '@/server/db/schema-bundle';
import { transactionContext, runCommittedEffects } from '@/server/db/transaction-context';

export type DbExecutor = PostgresJsDatabase<typeof schemaBundle>;

export function resolveDb(executor?: DbExecutor): DbExecutor {
  return executor ?? transactionContext.getStore()?.executor ?? db;
}

/** Roll back a rejected command's writes and deferred effects while retaining the outer receipt. */
export async function financialSavepoint<T>(work: () => Promise<T>): Promise<T> {
  const current = transactionContext.getStore();
  if (!current) throw new Error('FINANCIAL_TRANSACTION_REQUIRED');
  const effects = new Map<string, () => void>();
  const result = await current.executor.transaction((executor) =>
    transactionContext.run({ ...current, executor, afterCommit: effects }, work)
  );
  for (const [key, effect] of effects) current.afterCommit.set(key, effect);
  return result;
}

/** The command owns the transaction; nested command coordination reuses it. */
export async function financialTransaction<T>(
  work: (executor: DbExecutor) => Promise<T>,
  config?: Parameters<typeof db.transaction>[1]
): Promise<T> {
  const current = transactionContext.getStore();
  if (current) {
    // PostgreSQL isolation and access mode belong to the outer transaction.
    const isolation = current.config?.isolationLevel ?? 'read committed';
    const access = current.config?.accessMode ?? 'read write';
    if (
      (config?.isolationLevel && config.isolationLevel !== isolation) ||
      (config?.accessMode && config.accessMode !== access) ||
      (config?.deferrable !== undefined &&
        config.deferrable !== (current.config?.deferrable ?? false))
    ) {
      throw new Error('INCOMPATIBLE_NESTED_TRANSACTION');
    }
    return work(current.executor);
  }
  const afterCommit = new Map<string, () => void>();
  let endSettle: (() => void) | undefined;
  const result = await performanceStage('tx.total', async () => {
    try {
      return await db.transaction(
        (tx) =>
          transactionContext.run(
            { executor: tx, afterCommit, ...(config ? { config } : {}) },
            async () => {
              try {
                return await work(tx);
              } finally {
                endSettle = startPerformanceStage('tx.settle');
              }
            }
          ),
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
  return db.transaction(
    (executor) =>
      transactionContext.run(
        {
          executor,
          afterCommit: new Map(),
          config: { isolationLevel: 'repeatable read', accessMode: 'read only' },
        },
        () => work(executor)
      ),
    { isolationLevel: 'repeatable read', accessMode: 'read only' }
  );
}
