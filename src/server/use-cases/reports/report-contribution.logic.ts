import type { Category } from '@/lib/types';
import type { LedgerEntry } from '@/server/ledger/aggregate';
import type { Movement } from '@/server/ledger/classify';
import { moneyToMinorUnits } from '@/lib/utils/exact-money';

export const REPORT_CONTRIBUTION_TYPES = [
  'expense',
  'split_transfer',
  'income',
  'transfer',
] as const;
export type ReportContributionKind = (typeof REPORT_CONTRIBUTION_TYPES)[number];

/**
 * Category spending is signed (expense positive, expense reversal negative).
 * Income entries such as an ordinary refund remain inflows, not category
 * credits inferred by description or alias. Keep existing personal outgoing
 * split transfers and debit adjustments; group scope excludes both.
 */
export function reportExpenseContribution(
  entry: LedgerEntry,
  personId?: string,
  movement?: Movement
): { cents: bigint; kind: ReportContributionKind } | null {
  if (!personId) {
    if (entry.type !== 'expense') return null;
    const cents = moneyToMinorUnits(entry.amount);
    return cents !== BigInt(0) ? { cents, kind: 'expense' } : null;
  }

  if (!movement) throw new Error('Movement required for a personal expense contribution');
  const cents = movement.cashLegs.reduce(
    (sum, leg) =>
      leg.userId === personId && (entry.type === 'expense' || leg.signedCents > BigInt(0))
        ? sum + leg.signedCents
        : sum,
    BigInt(0)
  );
  if (cents === BigInt(0)) return null;
  return { cents, kind: movement.kind === 'split_transfer' ? 'split_transfer' : entry.type };
}

const foldCategoryKey = (value: string) => value.replace(/[A-Z]/g, (char) => char.toLowerCase());

export function createReportCategoryResolver(categories: readonly Category[]) {
  // Match IDs before aliases, matching the existing overview resolution rule.
  // Stable ID ordering avoids changing ambiguous key resolution with label order.
  const sorted = [...categories].sort((a, b) => a.id.localeCompare(b.id));
  const byId = new Map(sorted.map((category) => [category.id, category]));
  const byKey = new Map(sorted.map((category) => [foldCategoryKey(category.key), category]));
  return (value: string) => {
    const category = byId.get(value) ?? byKey.get(foldCategoryKey(value));
    return { identity: category?.id ?? value, category };
  };
}
