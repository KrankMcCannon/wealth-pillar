import { and, eq, inArray, sql } from 'drizzle-orm';
import { accounts, recurringTransactions, transactions } from '@/server/db/schema';
import type { DbExecutor } from '@/server/repositories/db-executor';
import type { CommitImportRowInput } from '@/lib/import/types';
import { recurringReadColumns } from '@/server/repositories/relational-projections';

/** Lock linked series before inserting, so concurrent imports cannot record the same occurrence. */
export async function assertImportRecurringOccurrences(
  rows: CommitImportRowInput[],
  tx: DbExecutor
) {
  const linked = rows.filter((row) => row.recurring_series_id);
  if (!linked.length) return;
  const groupId = rows[0]!.group_id;
  const ids = [...new Set(linked.map((row) => row.recurring_series_id!))].sort();
  const series = await tx
    .select({
      id: recurringTransactions.id,
      accountId: recurringTransactions.account_id,
      users: recurringReadColumns().user_ids,
      type: recurringTransactions.type,
      frequency: recurringTransactions.frequency,
      start: recurringTransactions.start_date,
      end: recurringTransactions.end_date,
      active: recurringTransactions.is_active,
    })
    .from(recurringTransactions)
    .innerJoin(accounts, eq(accounts.id, recurringTransactions.account_id))
    .where(and(inArray(recurringTransactions.id, ids), eq(accounts.group_id, groupId)))
    .orderBy(recurringTransactions.id)
    .for('update', { of: recurringTransactions });
  if (series.length !== ids.length) throw new Error('RECURRING_NOT_AVAILABLE');
  const byId = new Map(series.map((item) => [item.id, item]));
  const existing = await tx
    .select({
      series: transactions.recurring_series_id,
      date: transactions.date,
      hash: transactions.import_hash,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.group_id, groupId),
        inArray(transactions.recurring_series_id, ids),
        sql`(${transactions.recurring_series_id} in (select id from recurring_transactions where frequency = 'once') or ${transactions.date} in (${sql.join(
          [...new Set(linked.map((row) => row.date))].map((date) => sql`${date}::date`),
          sql`, `
        )}))`
      )
    );
  const hashes = new Set(existing.map((row) => row.hash).filter(Boolean));
  const occupied = new Set(
    existing.map(
      (row) =>
        `${row.series}:${byId.get(row.series ?? '')?.frequency === 'once' ? 'once' : row.date}`
    )
  );
  for (const row of linked) {
    const item = byId.get(row.recurring_series_id!);
    if (
      !item ||
      !item.active ||
      item.accountId !== row.account_id ||
      item.type !== row.type ||
      !item.users.includes(row.user_id) ||
      row.date < item.start ||
      (item.end && row.date > item.end) ||
      (item.frequency === 'once' && row.date !== item.start)
    )
      throw new Error('RECURRING_NOT_AVAILABLE');
    if (hashes.has(row.import_hash)) continue;
    const key = `${item.id}:${item.frequency === 'once' ? 'once' : row.date}`;
    if (occupied.has(key)) throw new Error('RECURRING_ALREADY_RECORDED');
    occupied.add(key);
    hashes.add(row.import_hash);
  }
}
