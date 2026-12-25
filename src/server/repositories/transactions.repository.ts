import { measureDatabaseMapping } from '@/server/db/telemetry';
import { minorUnitsToMoney, normalizeMoneyAmount } from '@/lib/utils/exact-money';
import { readWithRetry } from '@/server/db/read-with-retry';
import { financialDateKey } from '@/lib/utils/financial-date';
import { literalContainsPattern } from '@/lib/utils/sql-like';
import { transactions, accounts } from '@/server/db/schema';
import { and, desc, eq, or, sql, count, inArray, ilike, lt, getTableColumns } from 'drizzle-orm';
import { resolveDb, type DbExecutor } from '@/server/repositories/db-executor';
import type { FinancialLedgerRow } from '@/server/ledger/aggregate';

export interface TransactionScope {
  groupId?: string;
  userId?: string;
}

/** Exclusive lower bound for keyset pagination (same ordering as list: date desc, created_at desc, id desc). */
export interface TransactionCursorAfter {
  date: string;
  createdAt: string | null;
  id: string;
}

export interface TransactionFilterOptions {
  startDate?: Date;
  endDate?: Date;
  category?: string;
  categoryKeys?: string[];
  type?: 'income' | 'expense' | 'transfer';
  accountId?: string;
  userId?: string;
  searchQuery?: string;
  limit?: number;
  offset?: number;
  /** When set, fetches rows strictly after this cursor; do not pass offset together with this. */
  cursorAfter?: TransactionCursorAfter;
  /** When false, skips COUNT(*) and uses limit+1 overflow for hasMore (keyset / infinite scroll). Default false. */
  countTotal?: boolean;
  /** Reserve drill-through: classify both accounts in SQL before keyset pagination. */
  reserveViewerId?: string | null;
  /** Derived from the authenticated viewer; not a public filter. */
  memberViewerId?: string;
}

export type TransactionLedgerRow = Omit<typeof transactions.$inferSelect, 'created_at'> & {
  created_at: string | null;
};

export type InsertTransaction = typeof transactions.$inferInsert;
export type UpdateTransaction = typeof transactions.$inferInsert;

type AccountBalanceStateRow = { id: string; balance: string | null; version: string };

function accountBalanceUpdate(accountId: string, deltaAmount: bigint) {
  return sql`UPDATE accounts SET balance = balance + ${minorUnitsToMoney(deltaAmount)}::numeric, updated_at = clock_timestamp() WHERE id = ${accountId}::uuid`;
}

function transactionConditions(id: string, scope?: TransactionScope) {
  return and(
    eq(transactions.id, id),
    scope?.groupId ? eq(transactions.group_id, scope.groupId) : undefined,
    scope?.userId ? eq(transactions.user_id, scope.userId) : undefined
  );
}

// Keep the type predicate on the ledger row for the transfer keyset index.
// Same-group endpoint checks and destination/source ownership mirror
// classifyMovement; integration tests compare both sides at real SQL level.
function reserveContributionsPredicate(viewerId: string | null) {
  return sql`${transactions.type} = 'transfer' and ${transactions.amount} <> 0 and ${transactions.member_transfer_recipient_id} is null and exists (
          select 1
          from accounts reserve_source
          inner join accounts reserve_destination
            on reserve_destination.id = ${transactions.to_account_id}
           and reserve_destination.group_id = ${transactions.group_id}
          where reserve_source.id = ${transactions.account_id}
            and reserve_source.group_id = ${transactions.group_id}
            and (
              (coalesce(reserve_source.liquidity, case when reserve_source.type in ('savings', 'investments') then 'reserve' else 'spendable' end) = 'spendable'
               and coalesce(reserve_destination.liquidity, case when reserve_destination.type in ('savings', 'investments') then 'reserve' else 'spendable' end) = 'reserve')
              or
              (coalesce(reserve_source.liquidity, case when reserve_source.type in ('savings', 'investments') then 'reserve' else 'spendable' end) = 'reserve'
               and coalesce(reserve_destination.liquidity, case when reserve_destination.type in ('savings', 'investments') then 'reserve' else 'spendable' end) = 'spendable')
            )
            and (
              ${viewerId}::uuid is null
              or coalesce(
                case when cardinality(reserve_destination.user_ids) = 1 then reserve_destination.user_ids[1] end,
                case when cardinality(reserve_source.user_ids) = 1 then reserve_source.user_ids[1] end,
                ${transactions.user_id}
              ) = ${viewerId}::uuid
            )
        )`;
}

export class TransactionsRepository {
  /** Exact totals in one row, using the same scope as the paginated reserve ledger. */
  static async reserveTotals(
    groupId: string,
    viewerId: string | null,
    startDate: Date,
    endDate: Date,
    executor: DbExecutor
  ) {
    const [row] = await executor.execute<{
      deposits: string;
      withdrawals: string;
      count: string;
    }>(sql`
      with movements as (
        select case when coalesce(source.liquidity, case when source.type in ('savings', 'investments') then 'reserve' else 'spendable' end) = 'reserve'
          then -${transactions.amount} else ${transactions.amount} end as delta
        from ${transactions}
        join ${accounts} source on source.id = ${transactions.account_id}
        where ${transactions.group_id} = ${groupId}
          and ${transactions.date} >= ${financialDateKey(startDate)}
          and ${transactions.date} <= ${financialDateKey(endDate)}
          and ${reserveContributionsPredicate(viewerId)}
      )
      select coalesce(sum(delta) filter (where delta > 0), 0)::text as deposits,
        coalesce(-sum(delta) filter (where delta < 0), 0)::text as withdrawals,
        count(*)::text as count from movements
    `);
    if (!row) throw new Error('Reserve totals unavailable');
    return row;
  }

  /** SQL removes per-entry payloads while retaining every dimension used by the ledger rules. */
  static async aggregateByGroup(
    groupId: string,
    options: Pick<
      TransactionFilterOptions,
      'startDate' | 'endDate' | 'categoryKeys' | 'reserveViewerId'
    > & { aggregateLimit?: number } = {},
    executor?: DbExecutor
  ): Promise<FinancialLedgerRow[]> {
    if (!groupId?.trim()) throw new Error('Group ID is required');
    const read = () => {
      const query = resolveDb(executor)
        .select({
          date: transactions.date,
          user_id: transactions.user_id,
          account_id: transactions.account_id,
          to_account_id: transactions.to_account_id,
          member_transfer_recipient_id: transactions.member_transfer_recipient_id,
          type: transactions.type,
          category: transactions.category,
          amount: sql<string>`sum(${transactions.amount})`,
          transaction_count: count(),
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.group_id, groupId),
            options.reserveViewerId !== undefined
              ? reserveContributionsPredicate(options.reserveViewerId)
              : undefined,
            options.startDate
              ? sql`${transactions.date} >= ${financialDateKey(options.startDate)}`
              : undefined,
            options.endDate
              ? sql`${transactions.date} <= ${financialDateKey(options.endDate)}`
              : undefined,
            options.categoryKeys?.length
              ? inArray(transactions.category, options.categoryKeys)
              : undefined
          )
        )
        .groupBy(
          transactions.date,
          transactions.user_id,
          transactions.account_id,
          transactions.to_account_id,
          transactions.member_transfer_recipient_id,
          transactions.type,
          transactions.category,
          ...(options.reserveViewerId !== undefined ? [sql`sign(${transactions.amount})`] : [])
        );
      return options.aggregateLimit ? query.limit(options.aggregateLimit) : query;
    };
    return executor ? await read() : await readWithRetry(read);
  }

  static async getAccountBalanceState(accountIds: string[], executor: DbExecutor) {
    const ids = [...new Set(accountIds)];
    if (!ids.length) return { accountBalances: {}, accountBalanceVersions: {} };
    const rows = await executor
      .select({
        id: accounts.id,
        balance: accounts.balance,
        version: sql<string>`${accounts.balance_version}::text`,
      })
      .from(accounts)
      .where(inArray(accounts.id, ids));
    return {
      accountBalances: Object.fromEntries(rows.map((row) => [row.id, Number(row.balance)])),
      accountBalanceVersions: Object.fromEntries(rows.map((row) => [row.id, row.version])),
    };
  }
  /** Bounded keyset scans keep financial calculations complete without an unbounded SQL result. */
  static async *scanByGroup(
    groupId: string,
    options: Pick<
      TransactionFilterOptions,
      'startDate' | 'endDate' | 'userId' | 'categoryKeys'
    > = {},
    executor?: DbExecutor
  ): AsyncGenerator<TransactionLedgerRow[]> {
    let cursorAfter: TransactionCursorAfter | undefined;
    do {
      const page = await this.readGroupWindow(
        groupId,
        {
          ...options,
          limit: 1000,
          countTotal: false,
          ...(cursorAfter ? { cursorAfter } : {}),
        },
        executor
      );
      const rows = page.data as TransactionLedgerRow[];
      if (rows.length) yield rows;
      if (!page.hasMore) return;
      const last = rows.at(-1);
      if (!last?.date) throw new Error('Invalid ledger pagination cursor');
      cursorAfter = { date: last.date, createdAt: last.created_at, id: last.id };
    } while (true);
  }

  /**
   * Get transactions by group with filtering
   */
  static async getByGroup(
    groupId: string,
    options?: TransactionFilterOptions,
    executor?: DbExecutor
  ) {
    if (options?.cursorAfter && options.offset)
      throw new Error('Cursor and offset are mutually exclusive');
    if (options?.offset && !options.countTotal)
      throw new Error('Offset pagination requires an explicit total');
    const bounded = { ...options, limit: Math.min(100, Math.max(1, options?.limit ?? 50)) };
    return executor
      ? this.readGroupWindow(groupId, bounded, executor)
      : readWithRetry(() => this.readGroupWindow(groupId, bounded));
  }

  private static async readGroupWindow(
    groupId: string | undefined,
    options?: TransactionFilterOptions,
    executor?: DbExecutor
  ) {
    const dbConn = resolveDb(executor);
    const filterConditions = groupId ? [eq(transactions.group_id, groupId)] : [];
    if (!groupId && !options?.userId) throw new Error('Missing transaction scope');

    if (options?.startDate) {
      filterConditions.push(sql`${transactions.date} >= ${financialDateKey(options.startDate)}`);
    }
    if (options?.endDate) {
      filterConditions.push(sql`${transactions.date} <= ${financialDateKey(options.endDate)}`);
    }
    if (options?.category) {
      filterConditions.push(eq(transactions.category, options.category));
    }
    if (options?.categoryKeys?.length) {
      filterConditions.push(inArray(transactions.category, options.categoryKeys));
    }
    if (options?.type) {
      filterConditions.push(eq(transactions.type, options.type));
    }
    if (options?.reserveViewerId !== undefined) {
      filterConditions.push(reserveContributionsPredicate(options.reserveViewerId));
    }
    if (options?.accountId) {
      filterConditions.push(
        or(
          eq(transactions.account_id, options.accountId),
          eq(transactions.to_account_id, options.accountId)
        )!
      );
    }
    if (options?.memberViewerId) {
      const viewer = options.memberViewerId;
      const owns = (
        accountId: typeof transactions.account_id | typeof transactions.to_account_id
      ) =>
        sql`exists (select 1 from accounts private_leg where private_leg.id = ${accountId}
          and private_leg.group_id = ${transactions.group_id}
          and ${viewer}::uuid = any(private_leg.user_ids))`;
      const authored = sql`${transactions.user_id} = ${viewer}::uuid`;
      const sent = sql`(${authored} and ${owns(transactions.account_id)})`;
      const received = sql`(${transactions.member_transfer_recipient_id} = ${viewer}::uuid
        and ${owns(transactions.to_account_id)})`;
      filterConditions.push(sql`((${transactions.member_transfer_recipient_id} is null and ${authored}) or
        (${transactions.member_transfer_recipient_id} is not null and (${sent} or ${received})))`);
      // A member's account filter may not probe the other side of a transfer.
      if (options.accountId)
        filterConditions.push(sql`
        (${transactions.member_transfer_recipient_id} is null or
          (${sent} and ${transactions.account_id} = ${options.accountId}::uuid) or
          (${received} and ${transactions.to_account_id} = ${options.accountId}::uuid))
      `);
    } else if (options?.userId) {
      // The authorized group view may select either party; unscoped legacy
      // callers retain the ordinary authored-rows contract.
      filterConditions.push(
        groupId && options.reserveViewerId === undefined
          ? or(
              eq(transactions.user_id, options.userId),
              eq(transactions.member_transfer_recipient_id, options.userId)
            )!
          : eq(transactions.user_id, options.userId)
      );
    }
    if (options?.searchQuery) {
      filterConditions.push(
        ilike(transactions.description, literalContainsPattern(options.searchQuery))
      );
    }

    const dataConditions = [...filterConditions];
    if (options?.cursorAfter) {
      const cur = options.cursorAfter;
      dataConditions.push(
        or(
          lt(transactions.date, cur.date),
          and(
            eq(transactions.date, cur.date),
            cur.createdAt === null
              ? sql`${transactions.created_at} is null and ${transactions.id} < ${cur.id}::uuid`
              : sql`(${transactions.created_at} < ${cur.createdAt}::timestamptz or ${transactions.created_at} is null)`
          ),
          and(
            eq(transactions.date, cur.date),
            cur.createdAt === null
              ? sql`false`
              : sql`${transactions.created_at} = ${cur.createdAt}::timestamptz`,
            lt(transactions.id, cur.id)
          )
        )!
      );
    }

    const listWhere = and(...dataConditions);

    const countTotal = options?.countTotal === true;
    const pageLimit = options?.limit ?? 0;

    let total = 0;
    if (countTotal) {
      const countResult = await dbConn
        .select({ total: count() })
        .from(transactions)
        .where(and(...filterConditions));
      total = countResult[0]?.total ?? 0;
    }

    const fetchLimit = pageLimit > 0 ? pageLimit + 1 : undefined;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let query: any = dbConn
      .select({
        ...getTableColumns(transactions),
        historical_user_name: sql<
          string | null
        >`(select u.historical_name from users u where u.id = ${transactions.user_id} and u.deleted_at is not null)`,
        // JS Date truncates PostgreSQL microseconds. Bulk imports share a
        // timestamp, so losing precision here can skip every subsequent row.
        created_at: sql<string>`${transactions.created_at}::text`,
      })
      .from(transactions)
      .where(listWhere)
      .orderBy(
        desc(transactions.date),
        sql`${transactions.created_at} desc nulls last`,
        desc(transactions.id)
      );

    if (fetchLimit) {
      query = query.limit(fetchLimit);
      if (countTotal && options?.offset && !options.cursorAfter) {
        query = query.offset(options.offset);
      }
    }

    const rawData = await query;

    let data = rawData;
    let hasMore = false;

    if (pageLimit > 0) {
      hasMore = rawData.length > pageLimit;
      if (hasMore) {
        data = rawData.slice(0, pageLimit);
      }
    }

    return measureDatabaseMapping(() => ({ data, total, hasMore }));
  }

  /**
   * Get transactions by user with filtering
   */
  static async getByUser(userId: string, options?: TransactionFilterOptions) {
    if (options?.cursorAfter && options.offset)
      throw new Error('Cursor and offset are mutually exclusive');
    if (options?.offset && !options.countTotal)
      throw new Error('Offset pagination requires an explicit total');
    const bounded = { ...options, userId, limit: Math.min(100, Math.max(1, options?.limit ?? 50)) };
    return readWithRetry(() => this.readGroupWindow(undefined, bounded));
  }

  /**
   * Get transactions by account (including transfers)
   */
  /** Called only after the use case has locked the account row. */
  static async sumBalanceByAccount(accountId: string, executor: DbExecutor): Promise<string> {
    const [row] = await executor
      .select({
        balance: sql<string>`coalesce(sum(
        case when ${transactions.account_id} = ${accountId}::uuid then
          case when ${transactions.type} = 'income' then ${transactions.amount}
               when ${transactions.type} in ('expense', 'transfer') then -${transactions.amount}
               else 0 end
        else 0 end +
        case when ${transactions.type} = 'transfer' and ${transactions.to_account_id} = ${accountId}::uuid
          then ${transactions.amount} else 0 end
      ), 0)::text`,
      })
      .from(transactions)
      .where(or(eq(transactions.account_id, accountId), eq(transactions.to_account_id, accountId)));
    return row!.balance;
  }

  static async getByAccount(accountId: string, executor?: DbExecutor) {
    const data = await resolveDb(executor)
      .select()
      .from(transactions)
      .where(or(eq(transactions.account_id, accountId), eq(transactions.to_account_id, accountId)))
      .orderBy(desc(transactions.date), desc(transactions.created_at));

    return data;
  }

  /**
   * Get transaction by ID
   */
  static async getById(id: string, scope?: TransactionScope, executor?: DbExecutor) {
    const dbConn = resolveDb(executor);
    const [row] = await dbConn
      .select()
      .from(transactions)
      .where(transactionConditions(id, scope))
      .limit(1);
    return row || null;
  }

  /** Call inside the mutation transaction, before deriving the previous balance effect. */
  static async getByIdForUpdate(
    id: string,
    scope: TransactionScope | undefined,
    executor: DbExecutor
  ) {
    const [row] = await executor
      .select()
      .from(transactions)
      .where(transactionConditions(id, scope))
      .limit(1)
      .for('update');
    return row ?? null;
  }

  /**
   * Create a transaction
   */
  static async create(data: InsertTransaction, executor: DbExecutor) {
    const dbConn = resolveDb(executor);
    const [row] = await dbConn
      .insert(transactions)
      .values({ ...data, amount: normalizeMoneyAmount(data.amount) })
      .returning();
    return row;
  }

  /**
   * Bulk insert transactions; skips rows that conflict on (account_id, import_hash).
   */
  static async createMany(data: InsertTransaction[], executor: DbExecutor) {
    if (data.length === 0) return [];
    const dbConn = resolveDb(executor);
    return dbConn
      .insert(transactions)
      .values(data.map((row) => ({ ...row, amount: normalizeMoneyAmount(row.amount) })))
      .onConflictDoNothing({
        target: [transactions.account_id, transactions.import_hash],
        where: sql`${transactions.import_hash} IS NOT NULL`,
      })
      .returning();
  }

  static async findByAccountDateRange(
    accountId: string,
    startDate: string,
    endDate: string,
    executor?: DbExecutor
  ) {
    const dbConn = resolveDb(executor);
    return dbConn
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.account_id, accountId),
          sql`${transactions.date} >= ${startDate}`,
          sql`${transactions.date} <= ${endDate}`
        )
      );
  }

  static async findImportHashesForAccount(
    accountId: string,
    hashes: string[],
    executor?: DbExecutor
  ): Promise<string[]> {
    if (hashes.length === 0) return [];
    const dbConn = resolveDb(executor);
    const rows = await dbConn
      .select({ import_hash: transactions.import_hash })
      .from(transactions)
      .where(
        and(eq(transactions.account_id, accountId), inArray(transactions.import_hash, hashes))
      );
    return rows
      .map((row) => row.import_hash)
      .filter((hash): hash is string => typeof hash === 'string' && hash.length > 0);
  }

  static async findManualDuplicatesForAccount(
    accountId: string,
    startDate: string,
    endDate: string,
    executor?: DbExecutor
  ) {
    const dbConn = resolveDb(executor);
    return dbConn
      .select({
        date: transactions.date,
        amount: transactions.amount,
        type: transactions.type,
        description: transactions.description,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.account_id, accountId),
          sql`${transactions.date} >= ${startDate}`,
          sql`${transactions.date} <= ${endDate}`,
          sql`${transactions.import_hash} IS NULL`
        )
      );
  }

  /**
   * Update a transaction
   */
  static async update(id: string, data: Partial<UpdateTransaction>, executor: DbExecutor) {
    const dbConn = resolveDb(executor);
    const [row] = await dbConn
      .update(transactions)
      // updated_at will be handled or we manually pass it here
      .set({
        ...data,
        amount: data.amount === undefined ? undefined : normalizeMoneyAmount(data.amount),
        updated_at: new Date(),
      })
      .where(eq(transactions.id, id))
      .returning();
    return row;
  }

  /**
   * Delete a transaction
   */
  static async delete(id: string, executor: DbExecutor, scope?: TransactionScope) {
    const dbConn = resolveDb(executor);
    const [row] = await dbConn
      .delete(transactions)
      .where(transactionConditions(id, scope))
      .returning();
    return row;
  }

  /**
   * Delete all transactions for a user
   */
  static async deleteByUser(userId: string, executor: DbExecutor) {
    return resolveDb(executor)
      .delete(transactions)
      .where(eq(transactions.user_id, userId))
      .returning();
  }

  /**
   * Delete all transactions for an account
   */
  static async deleteByAccount(accountId: string, executor: DbExecutor) {
    return resolveDb(executor)
      .delete(transactions)
      .where(or(eq(transactions.account_id, accountId), eq(transactions.to_account_id, accountId)))
      .returning();
  }

  /**
   * Distinct category keys referenced by transactions in a group
   */
  static async getUsedCategoryKeysByGroup(groupId: string): Promise<string[]> {
    const rows = await resolveDb()
      .selectDistinct({ category: transactions.category })
      .from(transactions)
      .where(and(eq(transactions.group_id, groupId), sql`${transactions.category} IS NOT NULL`));

    return rows
      .map((row) => row.category)
      .filter((key): key is string => typeof key === 'string' && key.length > 0);
  }

  /** Apply a balance delta for callers that don't need a new receipt. */
  static async updateAccountBalance(accountId: string, deltaAmount: bigint, executor: DbExecutor) {
    await resolveDb(executor).execute(accountBalanceUpdate(accountId, deltaAmount));
  }

  /** Return exactly the balance and revision written by this statement, including BEFORE triggers. */
  static async updateAccountBalanceReturningState(
    accountId: string,
    deltaAmount: bigint,
    executor: DbExecutor
  ) {
    const [row] = await resolveDb(executor).execute<AccountBalanceStateRow>(
      sql`${accountBalanceUpdate(accountId, deltaAmount)} RETURNING id, balance, balance_version::text AS version`
    );
    return row;
  }
}
