import type { Account } from '@/lib/types';
import { minorUnitsToPresentation } from '@/lib/utils/exact-money';
import { decodeTransactionCursor, encodeTransactionCursor } from '@/lib/utils/transaction-cursor';
import type { LedgerEntry } from '@/server/ledger/aggregate';
import { classifyMovement, type MovementKind } from '@/server/ledger/classify';
import { writeContributionCursor } from '@/server/ledger/contribution-cursor';
import type { DbExecutor } from '@/server/repositories/db-executor';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';

const PAGE_SIZE = 8;
const SQL_PAGE = 100;
const MAX_BATCHES = 8;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export interface BudgetContributionRow {
  date: string;
  category: string;
  amount: number;
  kind: MovementKind;
  description?: string;
  editTargetId?: string;
}

export interface BudgetContributionPage {
  rows: BudgetContributionRow[];
  nextCursor: string | null;
}

type RowPosition = Required<Pick<LedgerEntry, 'id' | 'created_at' | 'date'>>;
export type BudgetContributionCursor = NonNullable<ReturnType<typeof decodeTransactionCursor>>;

export function parseBudgetContributionCursor(token: string): BudgetContributionCursor | undefined {
  if (token.length > 512 || !/^[0-9A-Za-z_-]+$/.test(token)) return undefined;
  const cursor = decodeTransactionCursor(token);
  if (!cursor || !UUID.test(cursor.id)) return undefined;
  const date = new Date(cursor.date + 'T00:00:00Z');
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== cursor.date)
    return undefined;
  return cursor;
}

/** One signed, auditable contribution per movement and owner. No counterpart identity. */
export function projectBudgetContribution(
  entry: LedgerEntry,
  accounts: Map<string, Account>,
  ownerId: string
) {
  const movement = classifyMovement(entry, accounts);
  const cents = movement.budgetLegs
    .filter((leg) => leg.userId === ownerId)
    .reduce((sum, leg) => sum + leg.signedCents, BigInt(0));
  return cents === BigInt(0) ? null : { cents, kind: movement.kind };
}

export function summarizeBudgetContributions(
  entries: LedgerEntry[],
  accounts: Map<string, Account>,
  ownerId: string
) {
  const byCategory = new Map<string, { cents: bigint; count: number }>();
  let total = BigInt(0);
  let count = 0;
  for (const entry of entries) {
    const contribution = projectBudgetContribution(entry, accounts, ownerId);
    if (!contribution) continue;
    const weight = 'transaction_count' in entry ? Number(entry.transaction_count) : 1;
    const previous = byCategory.get(entry.category) ?? { cents: BigInt(0), count: 0 };
    byCategory.set(entry.category, {
      cents: previous.cents + contribution.cents,
      count: previous.count + weight,
    });
    count += weight;
    total += contribution.cents;
  }
  return {
    net: minorUnitsToPresentation(total),
    count,
    byCategory: new Map(
      Array.from(byCategory, ([key, value]) => [
        key,
        { spent: minorUnitsToPresentation(value.cents), transactionCount: value.count },
      ])
    ),
  };
}

/**
 * Seek through bounded batches without filtering on the recording author's id:
 * destination owners also receive budget legs. The cursor is only a seek key;
 * the owning use case must validate scope and categories before calling.
 */
export async function readBudgetContributionPage(input: {
  groupId: string;
  ownerId: string;
  categoryKeys: string[];
  startDate: Date;
  endDate: Date;
  accounts: Map<string, Account>;
  cursor?: BudgetContributionCursor | undefined;
  cursorScope: readonly string[];
  executor: DbExecutor;
  allowOwnedRowEdit?: boolean;
}): Promise<BudgetContributionPage> {
  const rows: BudgetContributionRow[] = [];
  if (input.categoryKeys.length === 0) return { rows, nextCursor: null };

  let cursor = input.cursor;
  let lastScanned: RowPosition | undefined;
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const page = await TransactionsRepository.getByGroup(
      input.groupId,
      {
        startDate: input.startDate,
        endDate: input.endDate,
        categoryKeys: input.categoryKeys,
        limit: SQL_PAGE,
        ...(cursor ? { cursorAfter: cursor } : {}),
      },
      input.executor
    );
    for (const entry of page.data as (LedgerEntry & RowPosition)[]) {
      const contribution = projectBudgetContribution(entry, input.accounts, input.ownerId);
      if (contribution && rows.length === PAGE_SIZE) {
        return { rows, nextCursor: writeContributionCursor(lastScanned!, input.cursorScope) };
      }
      lastScanned = entry;
      if (contribution) {
        // Ordinary rows originating from an account the budget owner can see
        // retain their description; split/reserve contributions do not carry
        // the private description, account id or editable id of either side.
        const ordinary =
          entry.type !== 'transfer' &&
          entry.user_id === input.ownerId &&
          input.accounts.get(entry.account_id)?.user_ids.includes(input.ownerId);
        rows.push({
          date: String(entry.date).slice(0, 10),
          category: entry.category,
          amount: minorUnitsToPresentation(contribution.cents),
          kind: contribution.kind,
          ...(ordinary && entry.description ? { description: entry.description } : {}),
          ...(ordinary && input.allowOwnedRowEdit ? { editTargetId: entry.id } : {}),
        });
      }
    }
    if (!page.hasMore) return { rows, nextCursor: null };
    if (!lastScanned) throw new Error('Empty page with a continuation');
    cursor = parseBudgetContributionCursor(encodeTransactionCursor(lastScanned));
    if (!cursor) throw new Error('Invalid budget contribution cursor');
  }
  return {
    rows,
    nextCursor: lastScanned ? writeContributionCursor(lastScanned, input.cursorScope) : null,
  };
}
