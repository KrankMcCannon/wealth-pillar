import type { User } from '@/lib/types';
import { financialDateKey, financialDateTime } from '@/lib/utils/financial-date';
import { moneyToMinorUnits, minorUnitsToPresentation } from '@/lib/utils/exact-money';
import {
  hasContributionCursorShape,
  readContributionCursor,
  writeContributionCursor,
} from '@/server/ledger/contribution-cursor';
import { isAdmin } from '@/lib/utils/permissions';
import { accountsToMap, classifyMovement } from '@/server/ledger';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { consistentFinancialRead } from '@/server/repositories/db-executor';
import {
  TransactionsRepository,
  type TransactionLedgerRow,
} from '@/server/repositories/transactions.repository';
import { UsersRepository } from '@/server/repositories/users.repository';

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const PAGE_SIZE = 30;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export interface ReserveContributionQuery {
  startDate: string;
  endDate: string;
  member?: string;
  cursor?: string;
}

export async function getReserveContributions(actor: User, query: ReserveContributionQuery) {
  const groupId = actor.group_id;
  if (!groupId || !UUID.test(groupId)) return null;
  if (query.member && !UUID.test(query.member)) return null;
  if (!DATE_KEY.test(query.startDate) || !DATE_KEY.test(query.endDate)) return null;
  let startDate: Date, endDate: Date;
  try {
    startDate = financialDateTime(query.startDate).startOf('day').toJSDate();
    endDate = financialDateTime(query.endDate).endOf('day').toJSDate();
  } catch {
    return null;
  }
  if (startDate > endDate) return null;
  if (query.cursor && !hasContributionCursorShape(query.cursor)) return null;

  return consistentFinancialRead(async (executor) => {
    const current = await UsersRepository.findById(actor.id, executor);
    if (!current || current.group_id !== groupId) return null;
    const canViewGroup =
      isAdmin(actor) && (current.role === 'admin' || current.role === 'superadmin');
    if (!canViewGroup && query.member && query.member !== actor.id) return null;
    const viewerId = canViewGroup ? (query.member ?? null) : actor.id;
    if (viewerId && viewerId !== actor.id) {
      const viewer = await UsersRepository.findById(viewerId, executor);
      if (!viewer || viewer.group_id !== groupId) return null;
    }
    const cursorScope = [
      'reserve',
      groupId,
      actor.id,
      viewerId ?? '',
      query.startDate,
      query.endDate,
    ];
    const cursorAfter = query.cursor
      ? readContributionCursor(query.cursor, cursorScope)
      : undefined;
    if (query.cursor && (!cursorAfter || !UUID.test(cursorAfter.id))) return null;
    const options = { startDate, endDate, reserveViewerId: viewerId };
    const accounts = await AccountsRepository.findByGroup(groupId, executor);
    const aggregate = await TransactionsRepository.reserveTotals(
      groupId,
      viewerId,
      startDate,
      endDate,
      executor
    );
    const batch = await TransactionsRepository.getByGroup(
      groupId,
      { ...options, limit: PAGE_SIZE, ...(cursorAfter ? { cursorAfter } : {}) },
      executor
    );
    const accountsById = accountsToMap(accounts);
    const ledgerRows = batch.data as TransactionLedgerRow[];
    const rows = ledgerRows.map((row) => {
      const movement = classifyMovement(
        {
          date: row.date,
          amount: row.amount,
          account_id: row.account_id,
          to_account_id: row.to_account_id,
          user_id: row.user_id,
          type: row.type,
          category: row.category,
        },
        accountsById
      );
      if (
        !movement.savingsDeltaCents ||
        (viewerId !== null && movement.savingsUserId !== viewerId)
      ) {
        throw new Error('Reserve SQL and ledger classification disagree');
      }
      // Financial contributions are not ledger edit/read permission. No
      // account identity, transaction descriptions or foreign ownership fields.
      return {
        date: financialDateKey(row.date),
        value: minorUnitsToPresentation(movement.savingsDeltaCents),
      };
    });
    const tail = ledgerRows.at(-1);
    return {
      total: {
        deposits: minorUnitsToPresentation(moneyToMinorUnits(aggregate.deposits)),
        withdrawals: minorUnitsToPresentation(moneyToMinorUnits(aggregate.withdrawals)),
        net: minorUnitsToPresentation(
          moneyToMinorUnits(aggregate.deposits) - moneyToMinorUnits(aggregate.withdrawals)
        ),
        count: Number(aggregate.count),
      },
      rows,
      next: batch.hasMore && tail ? writeContributionCursor(tail, cursorScope) : null,
    };
  });
}
