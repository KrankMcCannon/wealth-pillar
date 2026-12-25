import { accountReadColumns, relationalReadsEnabled } from './relational-projections';
import { readWithRetry } from '@/server/db/read-with-retry';
import { accounts, accountManagers } from '@/server/db/schema';
import { eq, sql, getTableColumns, inArray, asc, and, isNull } from 'drizzle-orm';
import type { Account } from '@/lib/types';
import { resolveDb, type DbExecutor } from './db-executor';
import { normalizeMoneyAmount } from '@/lib/utils/exact-money';

const accountColumns = {
  ...getTableColumns(accounts),
  balance_version: sql<string>`${accounts.balance_version}::text`,
};

export class AccountsRepository {
  static async findAllForMember(id: string, executor: DbExecutor) {
    return await executor
      .select(accountReadColumns())
      .from(accounts)
      .where(sql`${id}::uuid = any(accounts.user_ids)`)
      .orderBy(asc(accounts.id))
      .for('no key update');
  }

  static async clearTransferConsent(id: string, executor: DbExecutor) {
    await executor.execute(
      sql`delete from member_transfer_settings where account_id = ${id}::uuid`
    );
  }

  static async managerIds(id: string, executor: DbExecutor): Promise<string[]> {
    const rows = await executor
      .select({ id: accountManagers.user_id })
      .from(accountManagers)
      .where(eq(accountManagers.account_id, id));
    return rows.map((row) => row.id);
  }

  static async replaceManagers(id: string, groupId: string, ids: string[], executor: DbExecutor) {
    await executor
      .delete(accountManagers)
      .where(and(eq(accountManagers.account_id, id), eq(accountManagers.group_id, groupId)));
    if (ids.length)
      await executor
        .insert(accountManagers)
        .values(
          [...new Set(ids)]
            .sort()
            .map((userId) => ({ account_id: id, group_id: groupId, user_id: userId }))
        );
  }

  static async findAuthorizationRows(ids: string[], executor?: DbExecutor) {
    if (!ids.length) return [];
    const columns = accountReadColumns();
    const query = resolveDb(executor)
      .select({
        id: accounts.id,
        group_id: accounts.group_id,
        user_ids: columns.user_ids,
        archived_at: accounts.archived_at,
      })
      .from(accounts)
      .where(inArray(accounts.id, [...new Set(ids)]))
      .orderBy(asc(accounts.id));
    return executor ? query.for('no key update') : query;
  }
  static async findByIdForUpdate(id: string, executor: DbExecutor): Promise<Account | null> {
    const [row] = await executor
      .select(accountReadColumns())
      .from(accounts)
      .where(eq(accounts.id, id))
      .for('update');
    return (row as unknown as Account) ?? null;
  }

  static async findById(id: string, executor?: DbExecutor): Promise<Account | null> {
    const rows = await resolveDb(executor)
      .select(accountReadColumns())
      .from(accounts)
      .where(eq(accounts.id, id));
    return (rows[0] as unknown as Account) ?? null;
  }

  static async findByGroup(groupId: string, executor?: DbExecutor): Promise<Account[]> {
    const read = () =>
      resolveDb(executor)
        .select(accountReadColumns())
        .from(accounts)
        .where(eq(accounts.group_id, groupId))
        .orderBy(accounts.created_at);
    return (executor ? await read() : await readWithRetry(read)) as unknown as Account[];
  }

  static async findByUser(userId: string): Promise<Account[]> {
    // user_ids is a uuid[] column – use @> (contains) operator
    return resolveDb()
      .select(accountReadColumns())
      .from(accounts)
      .where(
        and(
          isNull(accounts.archived_at),
          relationalReadsEnabled()
            ? sql`exists(select 1 from account_users x where x.account_id=accounts.id and x.user_id=${userId}::uuid)`
            : sql`${accounts.user_ids} @> ARRAY[${userId}]::uuid[]`
        )
      )
      .orderBy(accounts.created_at) as unknown as Account[];
  }

  static async countByUser(userId: string): Promise<number> {
    const result = await resolveDb()
      .select({ count: sql<number>`count(*)` })
      .from(accounts)
      .where(
        and(
          isNull(accounts.archived_at),
          relationalReadsEnabled()
            ? sql`exists(select 1 from account_users x where x.account_id=accounts.id and x.user_id=${userId}::uuid)`
            : sql`${accounts.user_ids} @> ARRAY[${userId}]::uuid[]`
        )
      );
    return Number(result[0]?.count ?? 0);
  }

  static async create(data: typeof accounts.$inferInsert, executor: DbExecutor): Promise<Account> {
    const rows = await executor
      .insert(accounts)
      .values({
        ...data,
        balance: data.balance == null ? data.balance : normalizeMoneyAmount(data.balance),
      })
      .returning(accountColumns);
    return rows[0] as unknown as Account;
  }

  static async update(
    id: string,
    data: Partial<typeof accounts.$inferInsert>,
    executor: DbExecutor
  ): Promise<Account> {
    const rows = await executor
      .update(accounts)
      .set({
        ...data,
        balance: data.balance == null ? data.balance : normalizeMoneyAmount(data.balance),
        updated_at: new Date(),
      })
      .where(eq(accounts.id, id))
      .returning(accountColumns);
    return rows[0] as unknown as Account;
  }

  static async delete(id: string, executor: DbExecutor): Promise<Account> {
    const rows = await executor
      .delete(accounts)
      .where(eq(accounts.id, id))
      .returning(accountColumns);
    return rows[0] as unknown as Account;
  }
}
