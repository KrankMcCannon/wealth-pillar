import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import type { Transaction } from '@/lib/types';
import type { CreateTransactionInput } from '@/server/use-cases/transactions/types';
import { getTempId } from '@/lib/utils/temp-id';

export type OptimisticEntryStatus = 'pending' | 'committed';

export interface OptimisticEntry {
  tempId: string;
  id: string;
  transaction: Transaction;
  status: OptimisticEntryStatus;
}

export interface OptimisticUpdateEntry {
  transaction: Transaction;
  original: Transaction;
  status: OptimisticEntryStatus;
  operations?: UpdateOperation[];
}

interface UpdateOperation {
  id: string;
  transaction: Transaction;
  original: Transaction;
  status: OptimisticEntryStatus;
}

function updateProjection(operations: UpdateOperation[]): OptimisticUpdateEntry | undefined {
  const latest = operations.at(-1);
  if (!latest) return undefined;
  return {
    transaction: latest.transaction,
    original: operations[0]!.original,
    status: latest.status,
    operations,
  };
}

export interface OptimisticDeleteEntry {
  original: Transaction;
  status: OptimisticEntryStatus;
}

export interface OptimisticOverlayState {
  pending: OptimisticEntry[];
  updated: Record<string, OptimisticUpdateEntry>;
  deleted: Record<string, OptimisticDeleteEntry>;
}

const emptyOverlay: OptimisticOverlayState = {
  pending: [],
  updated: {},
  deleted: {},
};

interface OptimisticTransactionState extends OptimisticOverlayState {
  addOptimistic: (transaction: Transaction, tempId: string) => void;
  commitOptimistic: (tempId: string, transaction: Transaction) => void;
  rollbackOptimistic: (tempId: string) => void;
  applyUpdateOptimistic: (
    id: string,
    transaction: Transaction,
    original: Transaction,
    operationId?: string
  ) => void;
  commitUpdateOptimistic: (id: string, transaction: Transaction, operationId?: string) => void;
  rollbackUpdateOptimistic: (id: string, operationId?: string) => void;
  reconcileUpdateOptimistic: (id: string, operationIds: string[], transaction: Transaction) => void;
  applyDeleteOptimistic: (id: string, original: Transaction) => void;
  commitDeleteOptimistic: (id: string) => void;
  rollbackDeleteOptimistic: (id: string) => void;
  pruneCommitted: (serverList: Transaction[]) => void;
  reset: () => void;
}

export const useOptimisticTransactionStore = create<OptimisticTransactionState>()(
  devtools(
    (set) => ({
      ...emptyOverlay,

      addOptimistic: (transaction, tempId) =>
        set(
          (state) => ({
            pending: [...state.pending, { tempId, id: tempId, transaction, status: 'pending' }],
          }),
          false,
          'optimistic/add'
        ),

      commitOptimistic: (tempId, transaction) =>
        set(
          (state) => ({
            pending: state.pending.map((entry) =>
              entry.tempId === tempId
                ? { ...entry, id: transaction.id, transaction, status: 'committed' as const }
                : entry
            ),
          }),
          false,
          'optimistic/commit'
        ),

      rollbackOptimistic: (tempId) =>
        set(
          (state) => ({
            pending: state.pending.filter((entry) => entry.tempId !== tempId),
          }),
          false,
          'optimistic/rollback'
        ),

      applyUpdateOptimistic: (id, transaction, original, operationId = getTempId('edit')) =>
        set(
          (state) => {
            const previous = state.updated[id]?.operations ?? [];
            const entry = updateProjection([
              ...previous,
              { id: operationId, transaction, original, status: 'pending' },
            ])!;
            return { updated: { ...state.updated, [id]: entry } };
          },
          false,
          'optimistic/applyUpdate'
        ),

      commitUpdateOptimistic: (id, transaction, operationId) =>
        set(
          (state) => {
            const entry = state.updated[id];
            if (!entry) return state;
            const operations = entry.operations ?? [];
            const target = operationId ?? operations.at(-1)?.id;
            const next = updateProjection(
              operations.map((operation) =>
                operation.id === target
                  ? { ...operation, transaction, status: 'committed' as const }
                  : operation
              )
            );
            return next ? { updated: { ...state.updated, [id]: next } } : state;
          },
          false,
          'optimistic/commitUpdate'
        ),

      rollbackUpdateOptimistic: (id, operationId) =>
        set(
          (state) => {
            const entry = state.updated[id];
            if (!entry) return state;
            const operations = entry.operations ?? [];
            const target = operationId ?? operations.at(-1)?.id;
            const next = updateProjection(
              operations.filter((operation) => operation.id !== target)
            );
            const { [id]: _removed, ...updated } = state.updated;
            return { updated: next ? { ...updated, [id]: next } : updated };
          },
          false,
          'optimistic/rollbackUpdate'
        ),

      reconcileUpdateOptimistic: (id, operationIds, transaction) =>
        set(
          (state) => {
            const operations = state.updated[id]?.operations;
            if (
              !operations?.length ||
              operations.some((operation) => operation.status !== 'committed') ||
              operations.length !== operationIds.length ||
              operations.some((operation, index) => operation.id !== operationIds[index])
            )
              return state;
            const last = operations.at(-1)!;
            const entry = updateProjection([{ ...last, transaction }])!;
            return { updated: { ...state.updated, [id]: entry } };
          },
          false,
          'optimistic/reconcileUpdate'
        ),

      applyDeleteOptimistic: (id, original) =>
        set(
          (state) => ({
            deleted: {
              ...state.deleted,
              [id]: { original, status: 'pending' },
            },
          }),
          false,
          'optimistic/applyDelete'
        ),

      commitDeleteOptimistic: (id) =>
        set(
          (state) => {
            const entry = state.deleted[id];
            if (!entry) return state;
            return {
              deleted: {
                ...state.deleted,
                [id]: { ...entry, status: 'committed' as const },
              },
            };
          },
          false,
          'optimistic/commitDelete'
        ),

      rollbackDeleteOptimistic: (id) =>
        set(
          (state) => {
            const { [id]: _removed, ...deleted } = state.deleted;
            return { deleted };
          },
          false,
          'optimistic/rollbackDelete'
        ),

      pruneCommitted: (serverList) =>
        set(
          (state) => {
            const serverById = new Map(
              serverList.map((transaction) => [transaction.id, transaction])
            );
            const updated = Object.fromEntries(
              Object.entries(state.updated).filter(([id, entry]) => {
                const server = serverById.get(id);
                const hasPending = entry.operations?.some(
                  (operation) => operation.status === 'pending'
                );
                return !(
                  server &&
                  !hasPending &&
                  (entry.operations?.length ?? 0) <= 1 &&
                  serverReflectsOptimistic(server, entry.transaction)
                );
              })
            );
            const deleted = Object.fromEntries(
              Object.entries(state.deleted).filter(
                ([id, entry]) => entry.status === 'pending' || serverById.has(id)
              )
            );
            return {
              pending: state.pending.filter((entry) => {
                const server = serverById.get(entry.id);
                if (server && serverReflectsOptimistic(server, entry.transaction)) return false;
                return entry.status === 'pending' || !server;
              }),
              updated,
              deleted,
            };
          },
          false,
          'optimistic/prune'
        ),

      reset: () => set(emptyOverlay, false, 'optimistic/reset'),
    }),
    { name: 'OptimisticTransactions' }
  )
);

export function serverReflectsOptimistic(server: Transaction, optimistic: Transaction): boolean {
  const day = (value: Transaction['date']) =>
    value instanceof Date
      ? Number.isNaN(value.getTime())
        ? ''
        : value.toISOString().slice(0, 10)
      : value.slice(0, 10);
  return (
    server.type === optimistic.type &&
    server.user_id === optimistic.user_id &&
    server.account_id === optimistic.account_id &&
    (server.to_account_id ?? null) === (optimistic.to_account_id ?? null) &&
    Number(server.amount) === Number(optimistic.amount) &&
    server.description === optimistic.description &&
    server.category === optimistic.category &&
    day(server.date) === day(optimistic.date)
  );
}

export function mergeOptimisticTransactions(
  serverList: Transaction[],
  overlay: OptimisticOverlayState,
  matchesFilters: (tx: Transaction) => boolean
): Transaction[] {
  const serverIds = new Set(serverList.map((transaction) => transaction.id));

  const mergedServer = serverList
    .filter((transaction) => !overlay.deleted[transaction.id])
    .map((transaction) => overlay.updated[transaction.id]?.transaction ?? transaction);

  const pendingToAdd = overlay.pending
    .filter(
      (entry) =>
        matchesFilters(entry.transaction) && !serverIds.has(entry.id) && !overlay.deleted[entry.id]
    )
    .map((entry) => overlay.updated[entry.id]?.transaction ?? entry.transaction);
  const pendingIds = new Set(pendingToAdd.map((transaction) => transaction.id));
  const updatesToAdd = Object.entries(overlay.updated)
    .filter(
      ([id, entry]) =>
        !serverIds.has(id) &&
        !overlay.deleted[id] &&
        !pendingIds.has(id) &&
        matchesFilters(entry.transaction)
    )
    .map(([, entry]) => entry.transaction);
  const extras = [...pendingToAdd, ...updatesToAdd];

  if (extras.length === 0) return mergedServer;
  return [...extras, ...mergedServer];
}

export function buildOptimisticTransaction(
  payload: CreateTransactionInput,
  tempId: string = getTempId('temp-tx')
): Transaction {
  const now = new Date().toISOString();
  return {
    id: tempId,
    description: payload.description,
    amount: payload.amount,
    type: payload.type,
    category: payload.category,
    date: payload.date,
    user_id: payload.user_id ?? null,
    account_id: payload.account_id,
    to_account_id: payload.to_account_id ?? null,
    group_id: payload.group_id ?? null,
    created_at: now,
    updated_at: now,
  };
}

export function buildOptimisticTransactionFromOriginal(
  original: Transaction,
  payload: CreateTransactionInput
): Transaction {
  const now = new Date().toISOString();
  return {
    ...original,
    description: payload.description,
    amount: payload.amount,
    type: payload.type,
    category: payload.category,
    date: payload.date,
    user_id: payload.user_id ?? null,
    account_id: payload.account_id,
    to_account_id: payload.to_account_id ?? null,
    group_id: payload.group_id ?? original.group_id ?? null,
    updated_at: now,
  };
}
