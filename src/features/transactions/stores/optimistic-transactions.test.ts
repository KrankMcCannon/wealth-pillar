import { describe, it, expect, beforeEach } from 'vitest';
import type { Transaction } from '@/lib/types';
import {
  buildOptimisticTransaction,
  mergeOptimisticTransactions,
  useOptimisticTransactionStore,
  type OptimisticEntry,
  type OptimisticOverlayState,
} from './optimistic-transactions';

function tx(id: string, overrides: Partial<Transaction> = {}): Transaction {
  return {
    id,
    description: 'Test',
    amount: 10,
    type: 'expense',
    category: 'food',
    date: '2024-06-01',
    user_id: 'u1',
    account_id: 'a1',
    created_at: '2024-06-01T10:00:00Z',
    updated_at: '2024-06-01T10:00:00Z',
    ...overrides,
  };
}

const emptyOverlay = (): OptimisticOverlayState => ({
  pending: [],
  updated: {},
  deleted: {},
});

describe('mergeOptimisticTransactions', () => {
  it('prepends pending entries that pass the filter and are not on the server list', () => {
    const pending: OptimisticEntry[] = [
      {
        tempId: 'temp-1',
        id: 'temp-1',
        transaction: tx('temp-1'),
        status: 'pending',
      },
    ];

    const result = mergeOptimisticTransactions(
      [tx('server-1')],
      { ...emptyOverlay(), pending },
      () => true
    );
    expect(result).toHaveLength(2);
    expect(result[0]?.id).toBe('temp-1');
  });

  it('dedupes committed entries already present on the server list', () => {
    const pending: OptimisticEntry[] = [
      {
        tempId: 'temp-1',
        id: 'real-1',
        transaction: tx('real-1'),
        status: 'committed',
      },
    ];

    const result = mergeOptimisticTransactions(
      [tx('real-1')],
      { ...emptyOverlay(), pending },
      () => true
    );
    expect(result).toHaveLength(1);
  });

  it('excludes entries that fail the filter predicate', () => {
    const pending: OptimisticEntry[] = [
      {
        tempId: 'temp-1',
        id: 'temp-1',
        transaction: tx('temp-1', { type: 'income' }),
        status: 'pending',
      },
    ];

    const result = mergeOptimisticTransactions(
      [tx('server-1')],
      { ...emptyOverlay(), pending },
      (transaction) => transaction.type === 'expense'
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('server-1');
  });

  it('replaces server rows with optimistic updates', () => {
    const overlay: OptimisticOverlayState = {
      pending: [],
      updated: {
        'server-1': {
          transaction: tx('server-1', { description: 'Updated', amount: 99 }),
          original: tx('server-1'),
          status: 'pending',
        },
      },
      deleted: {},
    };

    const result = mergeOptimisticTransactions([tx('server-1')], overlay, () => true);
    expect(result[0]?.description).toBe('Updated');
    expect(result[0]?.amount).toBe(99);
  });

  it('keeps an optimistic update that is missing from the current server page', () => {
    const overlay: OptimisticOverlayState = {
      pending: [],
      updated: {
        'loaded-later': {
          transaction: tx('loaded-later', { description: 'Updated' }),
          original: tx('loaded-later'),
          status: 'committed',
        },
      },
      deleted: {},
    };

    const result = mergeOptimisticTransactions([tx('server-1')], overlay, () => true);
    expect(result.map((row) => row.id)).toEqual(['loaded-later', 'server-1']);
    expect(result[0]?.description).toBe('Updated');
  });

  it('hides deleted server rows', () => {
    const overlay: OptimisticOverlayState = {
      pending: [],
      updated: {},
      deleted: {
        'server-1': { original: tx('server-1'), status: 'pending' },
      },
    };

    const result = mergeOptimisticTransactions(
      [tx('server-1'), tx('server-2')],
      overlay,
      () => true
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('server-2');
  });
});

describe('useOptimisticTransactionStore', () => {
  beforeEach(() => {
    useOptimisticTransactionStore.getState().reset();
  });

  it('adds, commits, and prunes optimistic entries', () => {
    const optimistic = buildOptimisticTransaction(
      {
        description: 'Coffee',
        amount: 3,
        type: 'expense',
        category: 'food',
        date: '2024-06-01',
        account_id: 'a1',
        user_id: 'u1',
        group_id: 'g1',
      },
      'temp-1'
    );

    useOptimisticTransactionStore.getState().addOptimistic(optimistic, 'temp-1');
    expect(useOptimisticTransactionStore.getState().pending).toHaveLength(1);

    const committed = tx('real-1');
    useOptimisticTransactionStore.getState().commitOptimistic('temp-1', committed);
    expect(useOptimisticTransactionStore.getState().pending[0]?.status).toBe('committed');

    useOptimisticTransactionStore.getState().pruneCommitted([committed]);
    expect(useOptimisticTransactionStore.getState().pending).toHaveLength(0);
  });

  it('keeps a committed transfer overlay while the server still has the old expense', () => {
    const original = tx('real-1');
    const optimistic = tx('real-1', {
      type: 'transfer',
      user_id: 'u2',
      account_id: 'a2',
      to_account_id: 'a3',
      amount: 40,
    });

    useOptimisticTransactionStore.getState().applyUpdateOptimistic('real-1', optimistic, original);
    useOptimisticTransactionStore.getState().commitUpdateOptimistic('real-1', optimistic);
    useOptimisticTransactionStore.getState().pruneCommitted([original]);

    expect(useOptimisticTransactionStore.getState().updated['real-1']?.transaction.type).toBe(
      'transfer'
    );

    useOptimisticTransactionStore.getState().pruneCommitted([optimistic]);
    expect(useOptimisticTransactionStore.getState().updated['real-1']).toBeUndefined();
  });

  it('keeps a committed overlay when the server page no longer includes the row', () => {
    const original = tx('real-1');
    const optimistic = tx('real-1', { description: 'Updated' });

    useOptimisticTransactionStore.getState().applyUpdateOptimistic('real-1', optimistic, original);
    useOptimisticTransactionStore.getState().commitUpdateOptimistic('real-1', optimistic);
    useOptimisticTransactionStore.getState().pruneCommitted([tx('other')]);

    expect(
      useOptimisticTransactionStore.getState().updated['real-1']?.transaction.description
    ).toBe('Updated');
  });

  it('keeps a pending operation until its own result is confirmed', () => {
    const original = tx('real-1');
    const optimistic = tx('real-1', {
      type: 'transfer',
      user_id: 'u2',
      to_account_id: 'a3',
      amount: 40,
    });

    useOptimisticTransactionStore.getState().applyUpdateOptimistic('real-1', optimistic, original);
    expect(useOptimisticTransactionStore.getState().updated['real-1']?.status).toBe('pending');

    useOptimisticTransactionStore.getState().pruneCommitted([optimistic]);
    expect(useOptimisticTransactionStore.getState().updated['real-1']?.status).toBe('pending');
    useOptimisticTransactionStore.getState().commitUpdateOptimistic('real-1', optimistic);
    useOptimisticTransactionStore.getState().pruneCommitted([optimistic]);
    expect(useOptimisticTransactionStore.getState().updated['real-1']).toBeUndefined();
  });

  it('does not undo a later successful edit when an earlier edit fails', () => {
    const store = useOptimisticTransactionStore.getState();
    const original = tx('real-1');
    const first = tx('real-1', { amount: 20 });
    const second = tx('real-1', { amount: 30 });
    store.applyUpdateOptimistic('real-1', first, original, 'A');
    store.applyUpdateOptimistic('real-1', second, first, 'B');
    store.commitUpdateOptimistic('real-1', second, 'B');
    store.rollbackUpdateOptimistic('real-1', 'A');
    expect(useOptimisticTransactionStore.getState().updated['real-1']?.transaction.amount).toBe(30);
    store.pruneCommitted([second]);
    expect(useOptimisticTransactionStore.getState().updated['real-1']).toBeUndefined();
  });

  it('restores a committed earlier edit when a later edit fails', () => {
    const store = useOptimisticTransactionStore.getState();
    const original = tx('real-1');
    const first = tx('real-1', { amount: 20 });
    store.applyUpdateOptimistic('real-1', first, original, 'A');
    store.applyUpdateOptimistic('real-1', tx('real-1', { amount: 30 }), first, 'B');
    store.commitUpdateOptimistic('real-1', first, 'A');
    store.rollbackUpdateOptimistic('real-1', 'B');
    expect(useOptimisticTransactionStore.getState().updated['real-1']).toMatchObject({
      transaction: first,
      status: 'committed',
    });
  });

  it('reconciles concurrent commits against the authoritative server result', () => {
    const store = useOptimisticTransactionStore.getState();
    const original = tx('real-1');
    const first = tx('real-1', { amount: 20, updated_at: '2024-06-01T10:00:02Z' });
    const second = tx('real-1', { amount: 30, updated_at: '2024-06-01T10:00:01Z' });
    store.applyUpdateOptimistic('real-1', first, original, 'A');
    store.applyUpdateOptimistic('real-1', second, first, 'B');
    store.commitUpdateOptimistic('real-1', second, 'B');
    store.commitUpdateOptimistic('real-1', first, 'A');
    store.pruneCommitted([second]);
    store.reconcileUpdateOptimistic('real-1', ['A', 'B'], first);
    expect(useOptimisticTransactionStore.getState().updated['real-1']?.transaction).toEqual(first);
    store.pruneCommitted([first]);
    expect(useOptimisticTransactionStore.getState().updated['real-1']).toBeUndefined();
  });

  it('ignores a reconciliation response after another edit starts', () => {
    const store = useOptimisticTransactionStore.getState();
    const original = tx('real-1');
    const first = tx('real-1', { amount: 20 });
    const second = tx('real-1', { amount: 30 });
    const third = tx('real-1', { amount: 40 });
    store.applyUpdateOptimistic('real-1', first, original, 'A');
    store.applyUpdateOptimistic('real-1', second, first, 'B');
    store.commitUpdateOptimistic('real-1', first, 'A');
    store.commitUpdateOptimistic('real-1', second, 'B');
    store.applyUpdateOptimistic('real-1', third, second, 'C');
    store.reconcileUpdateOptimistic('real-1', ['A', 'B'], first);
    expect(useOptimisticTransactionStore.getState().updated['real-1']?.transaction).toEqual(third);
  });

  it('rolls back pending entries on failure', () => {
    const optimistic = buildOptimisticTransaction(
      {
        description: 'Coffee',
        amount: 3,
        type: 'expense',
        category: 'food',
        date: '2024-06-01',
        account_id: 'a1',
        user_id: 'u1',
        group_id: 'g1',
      },
      'temp-1'
    );

    useOptimisticTransactionStore.getState().addOptimistic(optimistic, 'temp-1');
    useOptimisticTransactionStore.getState().rollbackOptimistic('temp-1');
    expect(useOptimisticTransactionStore.getState().pending).toHaveLength(0);
  });

  it('applies, commits, and rolls back optimistic updates', () => {
    const original = tx('real-1');
    const updated = tx('real-1', { amount: 50 });

    useOptimisticTransactionStore.getState().applyUpdateOptimistic('real-1', updated, original);
    expect(useOptimisticTransactionStore.getState().updated['real-1']?.transaction.amount).toBe(50);

    useOptimisticTransactionStore
      .getState()
      .commitUpdateOptimistic('real-1', tx('real-1', { amount: 51 }));
    expect(useOptimisticTransactionStore.getState().updated['real-1']?.status).toBe('committed');

    useOptimisticTransactionStore.getState().rollbackUpdateOptimistic('real-1');
    expect(useOptimisticTransactionStore.getState().updated['real-1']).toBeUndefined();
  });

  it('applies, commits, and rolls back optimistic deletes', () => {
    const original = tx('real-1');

    useOptimisticTransactionStore.getState().applyDeleteOptimistic('real-1', original);
    expect(useOptimisticTransactionStore.getState().deleted['real-1']?.status).toBe('pending');

    useOptimisticTransactionStore.getState().commitDeleteOptimistic('real-1');
    expect(useOptimisticTransactionStore.getState().deleted['real-1']?.status).toBe('committed');

    useOptimisticTransactionStore.getState().rollbackDeleteOptimistic('real-1');
    expect(useOptimisticTransactionStore.getState().deleted['real-1']).toBeUndefined();
  });
});
