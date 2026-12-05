import { budgetPeriods } from '@/server/db/schema';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
} from 'drizzle-orm';
import type { BudgetPeriod } from '@/lib/types';
import { serialize } from '@/lib/utils/serializer';
import { resolveDb, type DbExecutor } from '@/server/repositories/db-executor';
import { readWithRetry } from '@/server/db/read-with-retry';
import { normalizeMoneyAmount } from '@/lib/utils/exact-money';

export type InsertBudgetPeriod = typeof budgetPeriods.$inferInsert;
export type UpdateBudgetPeriod = Partial<InsertBudgetPeriod>;

export class BudgetPeriodsRepository {
  static async findById(id: string, executor?: DbExecutor): Promise<BudgetPeriod | null> {
    const dbConn = resolveDb(executor);
    const result = await dbConn
      .select()
      .from(budgetPeriods)
      .where(eq(budgetPeriods.id, id))
      .limit(1);
    return result.length > 0 ? (serialize(result[0]) as unknown as BudgetPeriod) : null;
  }

  static async findActiveByUser(
    userId: string,
    executor?: DbExecutor
  ): Promise<BudgetPeriod | null> {
    const dbConn = resolveDb(executor);
    const result = await dbConn
      .select()
      .from(budgetPeriods)
      .where(and(eq(budgetPeriods.user_id, userId), eq(budgetPeriods.is_active, true)))
      .limit(1);
    return result.length > 0 ? (serialize(result[0]) as unknown as BudgetPeriod) : null;
  }

  static async findPredecessors(
    userId: string,
    groupId: string,
    startDate: string,
    currentId: string,
    executor: DbExecutor
  ): Promise<BudgetPeriod[]> {
    const rows = await executor
      .select()
      .from(budgetPeriods)
      .where(
        and(
          eq(budgetPeriods.user_id, userId),
          eq(budgetPeriods.group_id, groupId),
          lte(budgetPeriods.start_date, startDate),
          ne(budgetPeriods.id, currentId)
        )
      )
      .orderBy(desc(budgetPeriods.start_date), desc(budgetPeriods.id))
      .limit(2);
    return serialize(rows) as unknown as BudgetPeriod[];
  }

  static async findHistoryPage(
    userId: string,
    groupId: string,
    limit: number,
    executor: DbExecutor,
    cursor?: { start: string; id: string }
  ) {
    return executor
      .select({
        id: budgetPeriods.id,
        start: budgetPeriods.start_date,
        end: budgetPeriods.end_date,
      })
      .from(budgetPeriods)
      .where(
        and(
          eq(budgetPeriods.user_id, userId),
          eq(budgetPeriods.group_id, groupId),
          isNotNull(budgetPeriods.end_date),
          or(eq(budgetPeriods.is_active, false), isNull(budgetPeriods.is_active)),
          cursor
            ? or(
                lt(budgetPeriods.start_date, cursor.start),
                and(eq(budgetPeriods.start_date, cursor.start), lt(budgetPeriods.id, cursor.id))
              )
            : undefined
        )
      )
      .orderBy(desc(budgetPeriods.start_date), desc(budgetPeriods.id))
      .limit(limit);
  }

  static async hasOverlappingPeriod(
    userId: string,
    start: string,
    end: string | null,
    excludedIds: string[],
    executor: DbExecutor
  ) {
    const [row] = await executor
      .select({ id: budgetPeriods.id })
      .from(budgetPeriods)
      .where(
        and(
          eq(budgetPeriods.user_id, userId),
          or(isNull(budgetPeriods.end_date), gte(budgetPeriods.end_date, start)),
          end ? lte(budgetPeriods.start_date, end) : undefined,
          excludedIds.length ? notInArray(budgetPeriods.id, excludedIds) : undefined
        )
      )
      .limit(1);
    return row !== undefined;
  }

  static async findByUser(userId: string, executor?: DbExecutor): Promise<BudgetPeriod[]> {
    const dbConn = resolveDb(executor);
    const result = await dbConn
      .select()
      .from(budgetPeriods)
      .where(eq(budgetPeriods.user_id, userId))
      .orderBy(desc(budgetPeriods.start_date));
    return serialize(result) as unknown as BudgetPeriod[];
  }

  static async findByUserIds(userIds: string[]): Promise<BudgetPeriod[]> {
    if (userIds.length === 0) return [];
    const result = await resolveDb()
      .select()
      .from(budgetPeriods)
      .where(inArray(budgetPeriods.user_id, [...new Set(userIds)]))
      .orderBy(desc(budgetPeriods.start_date));
    return serialize(result) as unknown as BudgetPeriod[];
  }

  static async findActiveByUserIds(userIds: string[]): Promise<BudgetPeriod[]> {
    if (userIds.length === 0) return [];
    const result = await readWithRetry(() =>
      resolveDb()
        .select()
        .from(budgetPeriods)
        .where(and(inArray(budgetPeriods.user_id, userIds), eq(budgetPeriods.is_active, true)))
    );
    return serialize(result) as unknown as BudgetPeriod[];
  }

  static async create(data: InsertBudgetPeriod, executor: DbExecutor): Promise<BudgetPeriod> {
    const dbConn = executor;
    const result = await dbConn
      .insert(budgetPeriods)
      .values(normalizePeriodAmounts(data))
      .returning();
    return serialize(result[0]) as unknown as BudgetPeriod;
  }

  static async update(
    id: string,
    data: UpdateBudgetPeriod,
    executor: DbExecutor
  ): Promise<BudgetPeriod> {
    const dbConn = executor;
    const result = await dbConn
      .update(budgetPeriods)
      .set({ ...normalizePeriodAmounts(data), updated_at: new Date() })
      .where(eq(budgetPeriods.id, id))
      .returning();
    return serialize(result[0]) as unknown as BudgetPeriod;
  }

  static async delete(id: string, executor: DbExecutor): Promise<void> {
    const dbConn = executor;
    await dbConn.delete(budgetPeriods).where(eq(budgetPeriods.id, id));
  }
}

function normalizePeriodAmounts<T extends Partial<InsertBudgetPeriod>>(data: T): T {
  return {
    ...data,
    spendable_spent:
      data.spendable_spent == null
        ? data.spendable_spent
        : normalizeMoneyAmount(data.spendable_spent),
    reserve_saved:
      data.reserve_saved == null ? data.reserve_saved : normalizeMoneyAmount(data.reserve_saved),
  };
}
