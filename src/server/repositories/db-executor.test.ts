import { describe, expect, it, vi } from 'vitest';
import { financialTransaction, consistentFinancialRead } from './db-executor';
import { transactionContext } from '@/server/db/transaction-context';
import type { DbExecutor } from './db-executor';

describe('nested financial transactions', () => {
  const executor = {} as DbExecutor;
  it('reuses the outer executor for compatible requests', async () => {
    await transactionContext.run({ executor, afterCommit: new Map() }, async () => {
      await expect(
        financialTransaction(async (tx) => tx, { isolationLevel: 'read committed' })
      ).resolves.toBe(executor);
    });
  });
  it('rejects incompatible isolation before executing work', async () => {
    const work = vi.fn();
    await transactionContext.run({ executor, afterCommit: new Map() }, async () => {
      await expect(financialTransaction(work, { isolationLevel: 'serializable' })).rejects.toThrow(
        'INCOMPATIBLE_NESTED_TRANSACTION'
      );
    });
    expect(work).not.toHaveBeenCalled();
  });
  it('rejects writes requested inside a read-only snapshot', async () => {
    await transactionContext.run(
      {
        executor,
        afterCommit: new Map(),
        config: { isolationLevel: 'repeatable read', accessMode: 'read only' },
      },
      async () => {
        await expect(
          financialTransaction(async () => true, { accessMode: 'read write' })
        ).rejects.toThrow('INCOMPATIBLE_NESTED_TRANSACTION');
        expect(() => consistentFinancialRead(async () => true)).toThrow(
          'CONSISTENT_READ_REQUIRES_OWN_TRANSACTION'
        );
      }
    );
  });
});
