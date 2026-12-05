import { performanceStage, tracePerformance } from '@/server/db/performance-trace';
import { withDatabaseOperation } from '@/server/db/telemetry';
import { cacheLife, cacheTag } from 'next/cache';
import { getTransactionsByGroupUseCase } from '../transactions/get-transactions.use-case';
import {
  getAccountsByGroupDeduped,
  getAllCategoriesDeduped,
} from '@/server/request-cache/services';
import { getBudgetsByGroupUseCase } from '../budgets/get-budgets.use-case';
import type { Transaction, Category, Account, Budget, User } from '@/lib/types';
import { scopeTransactionsListData } from '@/server/permissions/scope-page-data';
import type { TransactionFilterOptions } from '@/server/repositories/transactions.repository';
import { decodeTransactionCursor, encodeTransactionCursor } from '@/lib/utils/transaction-cursor';
import { resolveTransactionDateRangeBounds } from '@/lib/utils/transaction-date-range';

/** Fixed window size for transactions list (keyset infinite scroll). */
export const TRANSACTIONS_LIST_PAGE_SIZE = 50;

export interface TransactionsListQuery {
  user?: string;
  q?: string;
  type?: 'all' | 'income' | 'expense' | 'transfer';
  dateRange?: 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';
  startDate?: string;
  endDate?: string;
  account?: string;
  category?: string;
  /** Chiavi categoria separate da virgola (es. unione categorie di più budget). */
  categories?: string;
  /** Budget filter mode: load budgets metadata for banner. */
  budget?: string;
  /** Only spendable-to-reserve and reserve-to-spendable transfers. */
  reserve?: boolean;
  /** Opaque keyset cursor for load-more (server actions / internal). */
  cursor?: string;
}

export interface ResolvedTransactionFilters {
  userId?: string;
  searchQuery?: string;
  type?: 'income' | 'expense' | 'transfer';
  startDate?: Date;
  endDate?: Date;
  accountId?: string;
  category?: string;
  categoryKeys?: string[];
}

export interface TransactionsListData {
  transactions: Transaction[];
  hasMore: boolean;
  nextCursor?: string;
  appliedQuery: AppliedTransactionsQuery;
  categories: Category[];
  accounts: Account[];
  /** Present only when `?budget=` is in the URL (budget-filter banner). */
  budgets: Budget[];
}

export type AppliedTransactionsQuery = {
  user?: string;
  q?: string;
  type: 'all' | 'income' | 'expense' | 'transfer';
  dateRange: 'all' | 'today' | 'week' | 'month' | 'year' | 'custom';
  startDate?: string;
  endDate?: string;
  account?: string;
  category?: string;
  categories?: string;
  reserve?: boolean;
};

const LIST_QUERY_TYPES = ['all', 'income', 'expense', 'transfer'] as const;

export function parseTransactionsListType(
  raw: string | undefined
): TransactionsListQuery['type'] | undefined {
  return raw && (LIST_QUERY_TYPES as readonly string[]).includes(raw)
    ? (raw as TransactionsListQuery['type'])
    : undefined;
}

export function resolveDateRange(query: TransactionsListQuery): {
  startDate?: Date;
  endDate?: Date;
} {
  return resolveTransactionDateRangeBounds(query.dateRange ?? 'all', {
    ...(query.startDate ? { startDate: query.startDate } : {}),
    ...(query.endDate ? { endDate: query.endDate } : {}),
  });
}

export function resolveTransactionsFilters(
  query: TransactionsListQuery,
  currentUser: User
): ResolvedTransactionFilters {
  const resolvedDate = resolveDateRange(query);
  const isMember = currentUser.role === 'member';
  const userId = isMember ? currentUser.id : query.user;

  const parsedCategoryKeys = query.categories
    ? query.categories
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
    : [];

  return {
    ...(userId ? { userId } : {}),
    ...(query.q?.trim() ? { searchQuery: query.q.trim() } : {}),
    ...(query.type && query.type !== 'all' ? { type: query.type } : {}),
    ...(resolvedDate.startDate ? { startDate: resolvedDate.startDate } : {}),
    ...(resolvedDate.endDate ? { endDate: resolvedDate.endDate } : {}),
    ...(query.account ? { accountId: query.account } : {}),
    ...(parsedCategoryKeys.length > 0
      ? { categoryKeys: parsedCategoryKeys }
      : query.category
        ? { category: query.category }
        : {}),
  };
}

export function buildAppliedQuery(
  query: TransactionsListQuery,
  currentUser: User
): AppliedTransactionsQuery {
  const isMember = currentUser.role === 'member';
  return {
    ...(isMember ? { user: currentUser.id } : query.user ? { user: query.user } : {}),
    ...(query.q?.trim() ? { q: query.q.trim() } : {}),
    type: query.type ?? 'all',
    dateRange: query.dateRange ?? 'all',
    ...(query.startDate ? { startDate: query.startDate } : {}),
    ...(query.endDate ? { endDate: query.endDate } : {}),
    ...(query.account ? { account: query.account } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.categories ? { categories: query.categories } : {}),
    ...(query.reserve ? { reserve: true } : {}),
  };
}

/** The repository applies reserve classification before its 51-row keyset window. */
async function fetchReserveTransactionsWindow(
  groupId: string,
  filters: ResolvedTransactionFilters,
  cursor?: string,
  ownerOnly = false
): Promise<{ transactions: Transaction[]; hasMore: boolean; nextCursor?: string }> {
  const { userId, ...baseFilters } = filters;
  const result = await getTransactionsByGroupUseCase(
    groupId,
    buildTransactionRepositoryOptions(ownerOnly ? filters : baseFilters, {
      ...(cursor ? { cursor } : {}),
      reserveViewerId: userId ?? null,
      ...(ownerOnly && userId ? { memberViewerId: userId } : {}),
    })
  );
  const nextCursor = result.hasMore ? encodeNextCursor(result.data) : undefined;
  return {
    transactions: result.data,
    hasMore: result.hasMore,
    ...(nextCursor ? { nextCursor } : {}),
  };
}

export function buildTransactionRepositoryOptions(
  filters: ResolvedTransactionFilters,
  options?: {
    cursor?: string;
    limit?: number;
    reserveViewerId?: string | null | undefined;
    memberViewerId?: string;
  }
): TransactionFilterOptions {
  const decodedCursor = options?.cursor?.trim()
    ? decodeTransactionCursor(options.cursor.trim())
    : undefined;

  return {
    limit: Math.min(100, Math.max(1, options?.limit ?? TRANSACTIONS_LIST_PAGE_SIZE)),
    countTotal: false,
    ...(options?.memberViewerId ? { memberViewerId: options.memberViewerId } : {}),
    ...(decodedCursor
      ? {
          cursorAfter: {
            date: decodedCursor.date,
            createdAt: decodedCursor.createdAt,
            id: decodedCursor.id,
          },
        }
      : {}),
    ...(filters.userId ? { userId: filters.userId } : {}),
    ...(filters.searchQuery ? { searchQuery: filters.searchQuery } : {}),
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.startDate ? { startDate: filters.startDate } : {}),
    ...(filters.endDate ? { endDate: filters.endDate } : {}),
    ...(filters.accountId ? { accountId: filters.accountId } : {}),
    ...(filters.categoryKeys?.length ? { categoryKeys: filters.categoryKeys } : {}),
    ...(filters.category ? { category: filters.category } : {}),
    ...(options?.reserveViewerId !== undefined ? { reserveViewerId: options.reserveViewerId } : {}),
  };
}

function encodeNextCursor(rows: Transaction[]): string | undefined {
  const last = rows[rows.length - 1];
  if (!last) return undefined;
  return encodeTransactionCursor({
    date: last.date,
    created_at: last.created_at,
    id: last.id,
  });
}

export async function getTransactionsListData(
  groupId: string,
  query: TransactionsListQuery,
  currentUser: User
): Promise<TransactionsListData> {
  const data = await tracePerformance('recorded-ledger', () =>
    withDatabaseOperation('transactions', () =>
      performanceStage('ledger', () =>
        getCachedTransactionsListData(groupId, query, currentUser.id, currentUser.role)
      )
    )
  );
  return scopeTransactionsListData(data, currentUser);
}

async function getCachedTransactionsListData(
  groupId: string,
  query: TransactionsListQuery,
  userId: string,
  userRole: User['role']
): Promise<TransactionsListData> {
  'use cache';
  cacheLife('minutes');
  cacheTag(`group:${groupId}:transactions`);
  cacheTag(`group:${groupId}:accounts`);
  cacheTag(`group:${groupId}:categories`, `group:00000000-0000-0000-0000-000000000000:categories`);
  if (query.budget?.trim()) {
    cacheTag(`group:${groupId}:budgets`);
  }

  const currentUser = { id: userId, role: userRole } as User;
  const filters = resolveTransactionsFilters(query, currentUser);
  const fetchBudgets = Boolean(query.budget?.trim());
  // The keyset and its scope depend on filters, not on the option catalog.
  const [categories, accounts, budgets, window] = await Promise.all([
    getAllCategoriesDeduped(groupId),
    getAccountsByGroupDeduped(groupId),
    fetchBudgets ? getBudgetsByGroupUseCase(groupId) : Promise.resolve([] as Budget[]),
    readInitialTransactionsWindow(groupId, query.reserve, filters, userId, userRole),
  ]);
  return {
    ...window,
    appliedQuery: buildAppliedQuery(query, currentUser),
    categories,
    accounts,
    budgets,
  };
}

async function readInitialTransactionsWindow(
  groupId: string,
  reserve: TransactionsListQuery['reserve'],
  filters: ReturnType<typeof resolveTransactionsFilters>,
  userId: string,
  userRole: User['role']
) {
  if (reserve)
    return fetchReserveTransactionsWindow(groupId, filters, undefined, userRole === 'member');
  const result = await getTransactionsByGroupUseCase(
    groupId,
    buildTransactionRepositoryOptions(
      filters,
      userRole === 'member' ? { memberViewerId: userId } : undefined
    )
  );
  const nextCursor = result.hasMore ? encodeNextCursor(result.data) : undefined;
  return {
    transactions: result.data,
    hasMore: result.hasMore,
    ...(nextCursor ? { nextCursor } : {}),
  };
}

/** Uncached fetch for load-more server actions (no COUNT, keyset only). */
export async function fetchTransactionsWindow(
  groupId: string,
  query: TransactionsListQuery,
  currentUser: User
): Promise<{
  transactions: Transaction[];
  hasMore: boolean;
  nextCursor?: string;
}> {
  const filters = resolveTransactionsFilters(query, currentUser);
  if (query.reserve) {
    return fetchReserveTransactionsWindow(
      groupId,
      filters,
      query.cursor,
      currentUser.role === 'member'
    );
  }
  const repoOptions = buildTransactionRepositoryOptions(filters, {
    ...(currentUser.role === 'member' ? { memberViewerId: currentUser.id } : {}),
    ...(query.cursor ? { cursor: query.cursor } : {}),
  });
  const result = await getTransactionsByGroupUseCase(groupId, repoOptions);
  const nextCursor = result.hasMore ? encodeNextCursor(result.data) : undefined;
  return {
    transactions: result.data,
    hasMore: result.hasMore,
    ...(nextCursor ? { nextCursor } : {}),
  };
}
