import { lockPortfolio } from './portfolio-lock';
import { normalizeMoneyAmount } from '@/lib/utils/exact-money';
import { resolveDb, type DbExecutor } from './db-executor';
import { PortfolioSnapshotRepository } from './portfolio-snapshot.repository';
import { financialDateKey } from '@/lib/utils/financial-date';
import { investments } from '@/server/db/schema';
import { eq, and, inArray, sql } from 'drizzle-orm';

export class InvestmentRepository {
  static async findByUser(userId: string, executor?: DbExecutor) {
    return await resolveDb(executor)
      .select()
      .from(investments)
      .where(eq(investments.user_id, userId))
      .orderBy(investments.created_at);
  }

  static async findByUsers(userIds: string[]) {
    if (userIds.length === 0) return [];
    return await resolveDb()
      .select()
      .from(investments)
      .where(inArray(investments.user_id, userIds))
      .orderBy(investments.created_at);
  }

  static async getTotalsByUsers(userIds: string[]) {
    if (userIds.length === 0) {
      return { totalInvested: 0, totalTaxPaid: 0, count: 0 };
    }

    const [result] = await resolveDb()
      .select({
        totalInvested: sql<string>`coalesce(sum(${investments.amount}), 0)`,
        totalTaxPaid: sql<string>`coalesce(sum(${investments.tax_paid}), 0)`,
        count: sql<number>`count(*)::int`,
      })
      .from(investments)
      .where(inArray(investments.user_id, userIds));

    return {
      totalInvested: result?.totalInvested ?? '0',
      totalTaxPaid: result?.totalTaxPaid ?? '0',
      count: result?.count ?? 0,
    };
  }

  static async findById(id: string) {
    const records = await resolveDb().select().from(investments).where(eq(investments.id, id));
    return records.length > 0 ? records[0] : null;
  }

  static async findByIdAndUser(id: string, userId: string) {
    const records = await resolveDb()
      .select()
      .from(investments)
      .where(and(eq(investments.id, id), eq(investments.user_id, userId)));
    return records.length > 0 ? records[0] : null;
  }

  static async create(data: typeof investments.$inferInsert, tx: DbExecutor) {
    await lockPortfolio(data.user_id, tx);
    const [row] = await tx.insert(investments).values(normalizeInvestmentAmounts(data)).returning();
    if (row)
      await PortfolioSnapshotRepository.deleteFrom(
        row.user_id,
        financialDateKey(row.created_at ?? new Date()),
        tx
      );
    return row ?? null;
  }

  static async update(
    id: string,
    data: Partial<typeof investments.$inferInsert>,
    userId: string,
    tx: DbExecutor
  ) {
    await lockPortfolio(userId, tx);
    const [previous] = await tx
      .select()
      .from(investments)
      .where(and(eq(investments.id, id), eq(investments.user_id, userId)))
      .for('update');
    if (!previous) return null;
    const [row] = await tx
      .update(investments)
      .set({ ...normalizeInvestmentAmounts(data), user_id: userId, updated_at: new Date() })
      .where(and(eq(investments.id, id), eq(investments.user_id, userId)))
      .returning();
    if (row) {
      const first = financialDateKey(previous.created_at ?? new Date());
      const next = financialDateKey(row.created_at ?? new Date());
      await PortfolioSnapshotRepository.deleteFrom(userId, first < next ? first : next, tx);
    }
    return row ?? null;
  }

  static async delete(id: string, userId: string, tx: DbExecutor) {
    await lockPortfolio(userId, tx);
    const [row] = await tx
      .delete(investments)
      .where(and(eq(investments.id, id), eq(investments.user_id, userId)))
      .returning();
    if (row)
      await PortfolioSnapshotRepository.deleteFrom(
        userId,
        financialDateKey(row.created_at ?? new Date()),
        tx
      );
    return row ?? null;
  }
}

function normalizeInvestmentAmounts<T extends Partial<typeof investments.$inferInsert>>(
  data: T
): T {
  return {
    ...data,
    amount: data.amount == null ? data.amount : normalizeMoneyAmount(data.amount),
    tax_paid: data.tax_paid == null ? data.tax_paid : normalizeMoneyAmount(data.tax_paid),
    net_earn: data.net_earn == null ? data.net_earn : normalizeMoneyAmount(data.net_earn),
  };
}
