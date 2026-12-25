import { sql } from 'drizzle-orm';
import type { User } from '@/lib/types';
import { AccessScope } from '@/lib/permissions/access-scope';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { UsersRepository } from '@/server/repositories/users.repository';
import { transactionContext } from '@/server/db/transaction-context';

/** Admin visibility is restricted to the authenticated group, just like member visibility. */
export class FinancialResourcePolicy {
  readonly groupId: string;
  private readonly scope: AccessScope;
  private readonly actorRole: User['role'];

  constructor(user: User) {
    const groupId = user.group_id?.trim();
    if (!groupId) throw new Error('Gruppo non trovato');
    this.groupId = groupId;
    this.scope = AccessScope.for(user);
    this.actorRole = user.role;
  }

  assertGroup(groupId: unknown): void {
    if (groupId !== this.groupId) throw new Error('Permesso negato');
  }

  get resourceScope(): { groupId: string; userId?: string } {
    return {
      groupId: this.groupId,
      ...(!this.scope.isAdmin ? { userId: this.scope.viewerId } : {}),
    };
  }

  async assertRecurring(input: { account_id: string; user_ids: string[] }): Promise<void> {
    await this.assertUsers(input.user_ids);
    await this.assertUsableAccounts([input.account_id]);
  }

  async assertUsers(userIds: string[]): Promise<void> {
    if (!userIds.length || userIds.some((id) => !this.scope.canViewUser(id))) {
      throw new Error('Permesso negato');
    }
    await this.assertGroupMembers(userIds);
  }

  async assertGroupMembers(userIds: string[]): Promise<void> {
    if (!userIds.length) throw new Error('Permesso negato');
    const targets = [...new Set(userIds)];
    const users = await UsersRepository.findByIds(targets);
    const members = new Set(
      users.filter((user) => user.group_id === this.groupId).map((user) => user.id)
    );
    if (targets.some((id) => !members.has(id))) {
      throw new Error('Permesso negato');
    }
  }

  /** Recheck mutable membership under the same lock as the command. */
  async lockActor() {
    const executor = transactionContext.getStore()?.executor;
    if (!executor) throw new Error('FINANCIAL_WRITE_REQUIRES_TRANSACTION');
    await executor.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${'financial-commands:' + this.groupId}::text,0::bigint))`
    );
    const actor = await UsersRepository.lockById(this.scope.viewerId, executor);
    if (
      !actor ||
      actor.deleted_at ||
      actor.group_id !== this.groupId ||
      actor.role !== this.actorRole
    )
      throw new Error('AUTHORIZATION_CHANGED');
  }

  /** Management is explicit. Visibility alone never grants management rights.
   * The caller must hold the financial transaction through the subsequent write.
   */
  async assertAccountManagement(accountId: string, recovery = false) {
    const executor = transactionContext.getStore()?.executor;
    if (!executor) throw new Error('ACCOUNT_MANAGEMENT_REQUIRES_TRANSACTION');
    const account = await AccountsRepository.findByIdForUpdate(accountId, executor);
    if (!account || account.group_id !== this.groupId || account.archived_at) return null;
    const managers = await AccountsRepository.managerIds(accountId, executor);
    if (
      !managers.includes(this.scope.viewerId) &&
      !(recovery && this.scope.isAdmin && !managers.length)
    )
      return null;
    return { account, managers };
  }

  async assertUsableAccounts(accountIds: string[]): Promise<void> {
    await this.assertAccounts(accountIds);
    const rows = await AccountsRepository.findAuthorizationRows(
      [...new Set(accountIds)].sort(),
      transactionContext.getStore()?.executor
    );
    if (rows.some((row) => row.archived_at)) throw new Error('ACCOUNT_ARCHIVED');
  }

  async assertAccount(accountId: string): Promise<void> {
    const account = await AccountsRepository.findById(accountId);
    if (!account || account.group_id !== this.groupId || !this.scope.canViewShared(account)) {
      throw new Error('Permesso negato');
    }
  }

  async assertAccounts(accountIds: string[]): Promise<void> {
    if (process.env.DB_RELATIONAL_READS === 'false') {
      for (const id of [...new Set(accountIds)].sort()) await this.assertAccount(id);
      return;
    }
    const ids = [...new Set(accountIds)].sort();
    const rows = await AccountsRepository.findAuthorizationRows(
      ids,
      transactionContext.getStore()?.executor
    );
    if (
      rows.length !== ids.length ||
      rows.some((row) => row.group_id !== this.groupId || !this.scope.canViewShared(row))
    )
      throw new Error('Permesso negato');
  }

  async assertTransaction(
    input: {
      group_id: string | null;
      user_id: string | null;
      account_id: string;
      to_account_id?: string | null | undefined;
    },
    allowArchived = false
  ): Promise<void> {
    this.assertGroup(input.group_id);
    if (!input.user_id) throw new Error('User ID richiesto');
    await this.assertUsers([input.user_id]);
    const accounts = [input.account_id, ...(input.to_account_id ? [input.to_account_id] : [])];
    if (allowArchived) await this.assertAccounts(accounts);
    else await this.assertUsableAccounts(accounts);
  }
}
