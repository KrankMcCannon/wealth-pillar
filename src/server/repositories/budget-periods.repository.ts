import { budgetPeriods } from '@/server/db/schema';
import { and, desc, eq, inArray } from 'drizzle-orm';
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
