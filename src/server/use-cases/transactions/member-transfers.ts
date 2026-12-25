import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Account, User } from '@/lib/types';
import type {
  MemberTransferInput,
  MemberTransferOptions,
  MemberTransferReceipt,
} from '@/lib/types/member-transfer';
import { financialDateKey } from '@/lib/utils/financial-date';
import { moneyToMinorUnits, minorUnitsToMoney } from '@/lib/utils/exact-money';
import { resolveAccountLiquidity } from '@/lib/utils/account-classification';
import { invalidateTransactionCaches } from '@/lib/utils/cache-utils';
import { accounts, users } from '@/server/db/schema';
import { financialTransaction, resolveDb } from '@/server/repositories/db-executor';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';
import { applyTransactionBalanceAdjustments } from './transaction-balance';

export const memberTransfersEnabled = () =>
  process.env.WP_MEMBER_TRANSFERS === 'true' && process.env.DB_DURABLE_OPERATIONS !== 'false';

export class MemberTransferDenied extends Error {
  constructor() {
    super('MEMBER_TRANSFER_UNAVAILABLE');
  }
}

type Endpoint = Pick<
  typeof accounts.$inferSelect,
  'id' | 'group_id' | 'user_ids' | 'type' | 'liquidity' | 'archived_at'
>;
function canUseEndpoint(account: Endpoint | undefined, group: string, owner: string) {
  return (
    account?.group_id === group &&
    !account.archived_at &&
    account.user_ids.length === 1 &&
    account.user_ids[0] === owner &&
    resolveAccountLiquidity({
      type: account.type as Account['type'],
      liquidity:
        account.liquidity === 'spendable' || account.liquidity === 'reserve'
          ? account.liquidity
          : null,
    }) === 'spendable'
  );
}

export async function listMemberTransferOptions(actor: User): Promise<MemberTransferOptions> {
  const group = actor.group_id;
  if (!group || !memberTransfersEnabled()) throw new MemberTransferDenied();
  const result = await resolveDb().execute<{
    own_accounts: MemberTransferOptions['accounts'];
    recipients: MemberTransferOptions['recipients'];
    own_target: string | null;
  }>(sql`
    with membership as (
      select id from users where id = ${actor.id}::uuid and group_id = ${group}::uuid and role = ${actor.role}
    ), own as (
      select a.id, a.name from accounts a
      where a.group_id = ${group}::uuid and a.archived_at is null and a.user_ids = array[${actor.id}::uuid]
        and coalesce(a.liquidity, case when a.type in ('savings','investments') then 'reserve' else 'spendable' end) = 'spendable'
    ), eligible as (
      select u.id, u.name, s.account_id from member_transfer_settings s
      join users u on u.id = s.user_id and u.group_id = s.group_id
      join accounts a on a.id = s.account_id and a.group_id = s.group_id
      where s.group_id = ${group}::uuid and a.archived_at is null and a.user_ids = array[u.id]
        and coalesce(a.liquidity, case when a.type in ('savings','investments') then 'reserve' else 'spendable' end) = 'spendable'
    )
    select (select coalesce(jsonb_agg(own order by name, id), '[]'::jsonb) from own) own_accounts,
      (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]'::jsonb)
        from eligible where id <> ${actor.id}::uuid) recipients,
      (select account_id from eligible where id = ${actor.id}::uuid) own_target
    from membership
  `);
  const row = result[0];
  if (!row) throw new MemberTransferDenied();
  return {
    accounts: row.own_accounts,
    recipients: row.recipients,
    receivingAccountId: row.own_target,
  };
}

/** Called only inside the durable command transaction (group lock, current actor rechecked). */
export async function setMemberTransferDestination(actor: User, target: string | null) {
  if (!actor.group_id) throw new MemberTransferDenied();
  const group = actor.group_id;
  return financialTransaction(async (tx) => {
    if (target === null) {
      await tx.execute(
        sql`delete from member_transfer_settings where user_id=${actor.id}::uuid and group_id=${group}::uuid`
      );
      return;
    }
    if (!memberTransfersEnabled()) throw new MemberTransferDenied();
    const [row] = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, target), eq(accounts.group_id, group)))
      .for('no key update');
    if (!canUseEndpoint(row, group, actor.id)) throw new MemberTransferDenied();
    await tx.execute(sql`insert into member_transfer_settings(user_id, group_id, account_id)
      values(${actor.id}::uuid,${group}::uuid,${target}::uuid)
      on conflict (user_id) do update set account_id=excluded.account_id where member_transfer_settings.group_id=excluded.group_id`);
  });
}

/** Recheck both live endpoints, membership and consent under the durable group lock. */
export async function postMemberTransfer(
  actor: User,
  intent: MemberTransferInput
): Promise<MemberTransferReceipt> {
  const group = actor.group_id;
  if (!group || !memberTransfersEnabled() || actor.id === intent.recipientId)
    throw new MemberTransferDenied();
  const cents = moneyToMinorUnits(intent.amount);
  if (cents <= BigInt(0) || cents > BigInt(999999999999999)) throw new MemberTransferDenied();
  const amount = minorUnitsToMoney(cents);
  return financialTransaction(async (tx) => {
    const [recipient] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, intent.recipientId), eq(users.group_id, group)))
      .for('no key update');
    if (!recipient) throw new MemberTransferDenied();
    const [endpoint] = await tx.execute<{ account_id: string }>(
      sql`select account_id from member_transfer_settings
      where user_id=${recipient.id}::uuid and group_id=${group}::uuid`
    );
    if (!endpoint || endpoint.account_id === intent.sourceAccountId)
      throw new MemberTransferDenied();
    const endpoints = await tx
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.group_id, group),
          inArray(accounts.id, [intent.sourceAccountId, endpoint.account_id])
        )
      )
      .orderBy(accounts.id)
      .for('no key update');
    if (
      !canUseEndpoint(
        endpoints.find((a) => a.id === intent.sourceAccountId),
        group,
        actor.id
      ) ||
      !canUseEndpoint(
        endpoints.find((a) => a.id === endpoint.account_id),
        group,
        recipient.id
      )
    )
      throw new MemberTransferDenied();
    const [current] = await tx.execute<{ account_id: string }>(sql`
      select account_id from member_transfer_settings
      where user_id=${recipient.id}::uuid and group_id=${group}::uuid for update`);
    if (current?.account_id !== endpoint.account_id) throw new MemberTransferDenied();
    const date = financialDateKey(new Date());
    const row = await TransactionsRepository.create(
      {
        user_id: actor.id,
        group_id: group,
        type: 'transfer',
        amount,
        date,
        account_id: intent.sourceAccountId,
        to_account_id: endpoint.account_id,
        member_transfer_recipient_id: recipient.id,
        description: 'Trasferimento tra membri',
        category: 'wp_member_transfer',
        frequency: 'once',
      },
      tx
    );
    if (!row) throw new Error('MEMBER_TRANSFER_INSERT_FAILED');
    await applyTransactionBalanceAdjustments(row, 1, tx);
    invalidateTransactionCaches({
      groupId: group,
      accountId: row.account_id,
      toAccountId: row.to_account_id,
      userId: actor.id,
    });
    return { transactionId: row.id, date, amount };
  });
}
