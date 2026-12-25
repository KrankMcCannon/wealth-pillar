import { resolveDb, type DbExecutor } from './db-executor';
import { users } from '@/server/db/schema';
import { eq, inArray, and, notInArray, isNull, sql } from 'drizzle-orm';
import { transactionContext } from '@/server/db/transaction-context';
import { readWithRetry } from '@/server/db/read-with-retry';

export class UsersRepository {
  static async findById(id: string, executor?: DbExecutor) {
    const records = await resolveDb(executor).select().from(users).where(eq(users.id, id));
    return records.length > 0 ? records[0] : null;
  }

  static async findByClerkId(clerkId: string) {
    const records = transactionContext.getStore()
      ? await resolveDb().select().from(users).where(eq(users.clerk_id, clerkId))
      : await readWithRetry(() =>
          resolveDb().select().from(users).where(eq(users.clerk_id, clerkId))
        );
    return records.length > 0 ? records[0] : null;
  }

  static async findByIds(ids: string[]) {
    if (ids.length === 0) return [];
    return await resolveDb()
      .select({ id: users.id, group_id: users.group_id })
      .from(users)
      .where(and(inArray(users.id, ids), isNull(users.deleted_at)));
  }

  static async findByEmail(email: string) {
    const records = await resolveDb().select().from(users).where(eq(users.email, email));
    return records.length > 0 ? records[0] : null;
  }

  static async findByGroupId(groupId: string) {
    return readWithRetry(() =>
      resolveDb()
        .select()
        .from(users)
        .where(and(eq(users.group_id, groupId), isNull(users.deleted_at)))
    );
  }

  static async update(userId: string, data: Partial<typeof users.$inferInsert>) {
    const records = await resolveDb()
      .update(users)
      .set({ ...data, updated_at: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return records.length > 0 ? records[0] : null;
  }

  static async create(data: typeof users.$inferInsert) {
    const records = await resolveDb().insert(users).values(data).returning();
    return records.length > 0 ? records[0] : null;
  }

  static async lockIdentity(hash: string, executor: DbExecutor) {
    await executor.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${'clerk-identity:' + hash}::text,0::bigint))`
    );
  }

  static async isRetiredIdentity(hash: string, executor: DbExecutor) {
    const [row] = await executor
      .select({ id: users.id })
      .from(users)
      .where(eq(users.deleted_clerk_hash, hash));
    return !!row;
  }

  static async lockById(id: string, executor: DbExecutor) {
    const [row] = await executor.select().from(users).where(eq(users.id, id)).for('no key update');
    return row ?? null;
  }

  /** Remove personal data and memberships while preserving immutable ledger references. */
  static async retireIdentity(
    id: string,
    groupId: string | null,
    hash: string,
    name: string,
    executor: DbExecutor
  ) {
    await executor.execute(sql`delete from account_managers where user_id = ${id}::uuid`);
    await executor.execute(sql`update accounts set user_ids = array_remove(user_ids, ${id}::uuid), updated_at = now()
      where ${id}::uuid = any(user_ids)`);
    await executor.execute(sql`update recurring_transactions set user_ids = array_remove(user_ids, ${id}::text),
      is_active = case when cardinality(array_remove(user_ids, ${id}::text)) = 0 then false else is_active end,
      updated_at = now() where ${id}::text = any(user_ids)`);
    // These records belong to the departing profile. Ledger rows and transfer
    // endpoints retain their original IDs and balances.
    for (const table of [
      'bank_notification_events',
      'bank_merchant_rules',
      'bank_connections',
      'budget_periods',
      'budgets',
      'investments',
      'portfolio_value_snapshots',
      'user_preferences',
      'member_transfer_settings',
      'financial_operations',
      'group_invitations',
    ]) {
      const column =
        table === 'financial_operations'
          ? 'actor_id'
          : table === 'group_invitations'
            ? 'invited_by_user_id'
            : 'user_id';
      await executor.execute(
        sql`delete from ${sql.identifier(table)} where ${sql.identifier(column)} = ${id}::uuid`
      );
    }
    if (groupId)
      await executor.execute(sql`update groups set user_ids = array_remove(user_ids, ${id}::uuid),
      updated_at = now() where id = ${groupId}::uuid`);
    await executor
      .update(users)
      .set({
        clerk_id: null,
        email: `deleted+${id}@invalid.example`,
        name: 'Deleted user',
        avatar: '',
        theme_color: null,
        default_account_id: null,
        role: 'member',
        deleted_at: new Date(),
        historical_name: name,
        deleted_clerk_hash: hash,
        updated_at: new Date(),
      })
      .where(eq(users.id, id));
  }

  static async clearAccountDefaults(
    accountId: string,
    remaining: string[],
    executor: import('./db-executor').DbExecutor
  ) {
    return executor
      .update(users)
      .set({ default_account_id: null, updated_at: new Date() })
      .where(
        and(
          eq(users.default_account_id, accountId),
          remaining.length ? notInArray(users.id, remaining) : undefined
        )
      )
      .returning({ id: users.id, clerk_id: users.clerk_id, group_id: users.group_id });
  }

  static async delete(id: string) {
    await resolveDb().delete(users).where(eq(users.id, id));
  }
}
