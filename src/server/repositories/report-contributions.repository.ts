import { and, desc, eq, gte, inArray, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { readWithRetry } from '@/server/db/read-with-retry';
import { transactions, categories } from '@/server/db/schema';
import { SYSTEM_GROUP_ID } from '@/lib/constants';
import type { Category } from '@/lib/types';
import { resolveDb, type DbExecutor } from './db-executor';
import type { TransactionCursorAfter } from './transactions.repository';

const coordinates = {
  user_id: transactions.user_id,
  account_id: transactions.account_id,
  to_account_id: transactions.to_account_id,
  member_transfer_recipient_id: transactions.member_transfer_recipient_id,
  category: transactions.category,
  type: transactions.type,
};

interface DateFilter {
  groupId: string;
  start: string;
  end: string;
}

type OverviewWindow = { start: string; end: string };
type OverviewWindows = readonly [
  OverviewWindow,
  (OverviewWindow | undefined)?,
  (OverviewWindow | undefined)?,
];

interface OverviewScope {
  memberId: string;
  // Exclusive ownership affects source and destination cash attribution.
  // Shared transfer accounts can still use the recorded transaction actor.
  exclusiveAccountIds: string[];
}

export interface ReportCategoryFilter extends DateFilter {
  // Always reapply the exact canonical alias resolution in the use case.
  category: { id: string; key?: string | undefined };
  memberId?: string | undefined;
  memberExclusiveAccountIds: string[];
}

function datePredicates(input: DateFilter) {
  return [
    eq(transactions.group_id, input.groupId),
    gte(transactions.date, input.start),
    lte(transactions.date, input.end),
  ];
}

function categoryPredicates(input: ReportCategoryFilter) {
  const cat =
    input.category.key === undefined
      ? eq(transactions.category, input.category.id)
      : or(
          eq(transactions.category, input.category.id),
          sql`translate(${transactions.category}, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = translate(${input.category.key}, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')`
        );
  const ownerCandidates = [
    input.memberId ? eq(transactions.user_id, input.memberId) : undefined,
    input.memberId ? eq(transactions.member_transfer_recipient_id, input.memberId) : undefined,
    ...(input.memberExclusiveAccountIds.length
      ? [
          inArray(transactions.account_id, input.memberExclusiveAccountIds),
          inArray(transactions.to_account_id, input.memberExclusiveAccountIds),
        ]
      : []),
  ];
  const contributors = input.memberId
    ? or(
        and(
          eq(transactions.user_id, input.memberId),
          or(
            and(eq(transactions.type, 'income'), lt(transactions.amount, '0')),
            and(eq(transactions.type, 'expense'), ne(transactions.amount, '0'))
          )
        ),
        and(eq(transactions.type, 'transfer'), ne(transactions.amount, '0'), or(...ownerCandidates))
      )
    : and(eq(transactions.type, 'expense'), ne(transactions.amount, '0'));
  return and(...datePredicates(input), cat, contributors);
}

function keyset(cursor: TransactionCursorAfter): SQL | undefined {
  return or(
    lt(transactions.date, cursor.date),
    and(
      eq(transactions.date, cursor.date),
      cursor.createdAt === null
        ? sql`${transactions.created_at} is null and ${transactions.id} < ${cursor.id}::uuid`
        : or(
            sql`${transactions.created_at} < ${cursor.createdAt}::timestamptz`,
            sql`${transactions.created_at} is null`,
            sql`${transactions.created_at} = ${cursor.createdAt}::timestamptz and ${transactions.id} < ${cursor.id}::uuid`
          )
    )
  );
}

export class ReportContributionsRepository {
  /** Classification is linear per sign, not after netting positive and negative entries. */
  static overview(input: DateFilter) {
    return readWithRetry(() => this.overviewQuery(input, resolveDb()));
  }

  static overviewQuery(input: DateFilter, db: DbExecutor) {
    return db
      .select({
        ...coordinates,
        date: transactions.date,
        amount: sql<string>`sum(${transactions.amount})`,
        transaction_count: sql<number>`count(*)::int`,
      })
      .from(transactions)
      .where(and(...datePredicates(input)))
      .groupBy(...Object.values(coordinates), transactions.date, sql`sign(${transactions.amount})`);
  }

  /** Each requested window is a separate bounded branch of one SQL statement.
   * Amount sign remains part of the key; no day groups or gap rows cross the wire.
   */
  static overviewWindows(groupId: string, windows: OverviewWindows, scope?: OverviewScope) {
    return readWithRetry(() => this.overviewWindowsQuery(groupId, windows, scope, resolveDb()));
  }

  static overviewWindowsQuery(
    groupId: string,
    windows: OverviewWindows,
    scope: OverviewScope | undefined,
    db: DbExecutor
  ) {
    const memberTransfers = scope
      ? or(
          eq(transactions.user_id, scope.memberId),
          eq(transactions.member_transfer_recipient_id, scope.memberId),
          ...(scope.exclusiveAccountIds.length
            ? [
                inArray(transactions.account_id, scope.exclusiveAccountIds),
                inArray(transactions.to_account_id, scope.exclusiveAccountIds),
              ]
            : [])
        )
      : undefined;
    const candidate = scope
      ? or(
          and(ne(transactions.type, 'transfer'), eq(transactions.user_id, scope.memberId)),
          and(eq(transactions.type, 'transfer'), memberTransfers)
        )
      : undefined;
    const actor = scope
      ? transactions.user_id
      : sql<
          string | null
        >`case when ${transactions.member_transfer_recipient_id} is not null then ${transactions.user_id} end`;
    const branches = windows
      .filter((value): value is OverviewWindow => value !== undefined)
      .map(({ start, end }, i) =>
        db
          .select({
            ...coordinates,
            user_id: actor,
            window: sql<number>`${i}::int`,
            date: sql<string>`${start}::text`,
            amount: sql<string>`sum(${transactions.amount})`,
            transaction_count: sql<number>`count(*)::int`,
          })
          .from(transactions)
          .where(and(...datePredicates({ groupId, start, end }), candidate))
          .groupBy(
            actor,
            transactions.account_id,
            transactions.to_account_id,
            transactions.member_transfer_recipient_id,
            transactions.category,
            transactions.type,
            sql`sign(${transactions.amount})`
          )
      );
    const [first, second, third] = branches;
    if (!second) return first!;
    const joined = first!.unionAll(second);
    return third ? joined.unionAll(third) : joined;
  }

  /** No date bucket is needed to classify within an already bounded single window. */
  static totalInputs(input: ReportCategoryFilter, limit: number, executor: DbExecutor) {
    return executor
      .select({
        ...coordinates,
        date: sql<string>`${input.start}::text`,
        amount: sql<string>`sum(${transactions.amount})`,
        transaction_count: sql<number>`count(*)::int`,
      })
      .from(transactions)
      .where(categoryPredicates(input))
      .groupBy(...Object.values(coordinates), sql`sign(${transactions.amount})`)
      .limit(limit);
  }

  static pageInputs(
    input: ReportCategoryFilter,
    limit: number,
    cursor: TransactionCursorAfter | undefined,
    executor: DbExecutor
  ) {
    return executor
      .select({
        ...coordinates,
        id: transactions.id,
        date: transactions.date,
        created_at: sql<string | null>`${transactions.created_at}::text`,
        amount: transactions.amount,
        description: transactions.description,
      })
      .from(transactions)
      .where(and(categoryPredicates(input), cursor ? keyset(cursor) : undefined))
      .orderBy(
        desc(transactions.date),
        sql`${transactions.created_at} desc nulls last`,
        desc(transactions.id)
      )
      .limit(limit);
  }

  static async availableCategories(groupId: string, executor: DbExecutor): Promise<Category[]> {
    const rows = await executor
      .select()
      .from(categories)
      .where(or(eq(categories.group_id, groupId), eq(categories.group_id, SYSTEM_GROUP_ID)));
    return rows as unknown as Category[];
  }
}
