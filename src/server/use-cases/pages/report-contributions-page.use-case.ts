import type { User } from '@/lib/types';
import { financialDateKey } from '@/lib/utils/financial-date';
import { isAdmin } from '@/lib/utils/permissions';
import {
  hasContributionCursorShape,
  readContributionCursor,
  writeContributionCursor,
} from '@/server/ledger/contribution-cursor';
import { minorUnitsToPresentation } from '@/lib/utils/exact-money';
import { ledgerEntryCount } from '@/server/ledger/aggregate';
import { addActivity, emptyActivity, presentActivity } from '@/server/ledger/signed-activity';
import { accountsToMap, classifyMovement } from '@/server/ledger/classify';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { UsersRepository } from '@/server/repositories/users.repository';
import { consistentFinancialRead } from '@/server/repositories/db-executor';
import { ReportContributionsRepository } from '@/server/repositories/report-contributions.repository';
import { formatCategoryFallback } from '../reports/report.logic';
import {
  createReportCategoryResolver,
  reportExpenseContribution,
  type ReportContributionKind,
} from '../reports/report-contribution.logic';

const MAX_AGGREGATE_BUCKETS = 20_000;
const PAGE_SIZE = 30;
const MAX_PAGE_CANDIDATES = 300;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export interface ReportContributionRequest {
  startDate: string;
  endDate: string;
  category: string;
  member?: string;
  after?: string;
}

export type ReportContributionRow = {
  date: string;
  amount: number;
  kind: ReportContributionKind;
  description: string | null;
};

function isDay(value: string) {
  try {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && financialDateKey(value) === value;
  } catch {
    return false;
  }
}

export function parseReportContributionRequest(
  params: Record<string, string | string[] | undefined>
) {
  const { startDate, endDate, category, member, after } = params;
  if (
    typeof startDate !== 'string' ||
    typeof endDate !== 'string' ||
    !isDay(startDate) ||
    !isDay(endDate) ||
    startDate > endDate ||
    typeof category !== 'string' ||
    !category ||
    category.length > 255 ||
    (member !== undefined && (typeof member !== 'string' || !UUID.test(member))) ||
    (after !== undefined && (typeof after !== 'string' || !hasContributionCursorShape(after)))
  )
    return null;
  return {
    startDate,
    endDate,
    category,
    ...(member ? { member } : {}),
    ...(after ? { after } : {}),
  };
}

/** A member is never allowed to delegate scope to another user or to group totals. */
export function resolveReportContributionMember(viewer: User, requested?: string) {
  if (isAdmin(viewer)) return requested;
  if (requested && requested !== viewer.id) throw new Error('NOT_FOUND');
  return viewer.id;
}

export async function getReportContributionsPage(viewer: User, request: ReportContributionRequest) {
  const view = parseReportContributionRequest({ ...request });
  if (!view || !viewer.group_id || !UUID.test(viewer.id) || !UUID.test(viewer.group_id)) {
    throw new Error('NOT_FOUND');
  }
  const groupId = viewer.group_id;
  // Everything needed for this response lives in one read-only snapshot.
  // Subsequent navigations explicitly recalculate the current view.
  return consistentFinancialRead(async (executor) => {
    const currentViewer = await UsersRepository.findById(viewer.id, executor);
    if (!currentViewer || currentViewer.group_id !== groupId) throw new Error('NOT_FOUND');
    const memberId = resolveReportContributionMember(currentViewer, view.member);
    if (memberId && memberId !== viewer.id) {
      const member = await UsersRepository.findById(memberId, executor);
      if (!member || member.group_id !== groupId) throw new Error('NOT_FOUND');
    }
    const [accounts, categories] = await Promise.all([
      memberId ? AccountsRepository.findByGroup(groupId, executor) : Promise.resolve([]),
      ReportContributionsRepository.availableCategories(groupId, executor),
    ]);
    const accountsMap = accountsToMap(accounts);
    const resolveCategory = createReportCategoryResolver(categories);
    const target = resolveCategory(view.category);
    const filter = {
      groupId,
      start: view.startDate,
      end: view.endDate,
      category: { id: target.identity, key: target.category?.key },
      memberId,
      memberExclusiveAccountIds: memberId
        ? accounts
            .filter(({ user_ids: owners }) => owners.length === 1 && owners[0] === memberId)
            .map(({ id }) => id)
        : [],
    };
    const getContribution = (entry: Parameters<typeof reportExpenseContribution>[0]) => {
      if (resolveCategory(entry.category).identity !== target.identity) return null;
      return reportExpenseContribution(
        entry,
        memberId,
        memberId ? classifyMovement(entry, accountsMap) : undefined
      );
    };
    const cursorScope = [
      'report-category-net',
      groupId,
      currentViewer.id,
      memberId ?? '',
      target.identity,
      view.startDate,
      view.endDate,
    ];
    const cursor = view.after ? readContributionCursor(view.after, cursorScope) : undefined;
    if (view.after && (!cursor || cursor.date < view.startDate || cursor.date > view.endDate)) {
      throw new Error('NOT_FOUND');
    }
    const [buckets, candidates] = await Promise.all([
      ReportContributionsRepository.totalInputs(filter, MAX_AGGREGATE_BUCKETS + 1, executor),
      ReportContributionsRepository.pageInputs(filter, MAX_PAGE_CANDIDATES + 1, cursor, executor),
    ]);
    const activity =
      buckets.length > MAX_AGGREGATE_BUCKETS
        ? null
        : presentActivity(
            buckets.reduce((sum, entry) => {
              const contribution = getContribution(entry);
              return contribution
                ? addActivity(sum, contribution.cents, ledgerEntryCount(entry))
                : sum;
            }, emptyActivity)
          );
    const rows: ReportContributionRow[] = [];
    let scanned = 0;
    for (
      ;
      scanned < Math.min(candidates.length, MAX_PAGE_CANDIDATES) && rows.length < PAGE_SIZE;
      scanned++
    ) {
      const entry = candidates[scanned]!;
      const { created_at: _createdAt, ...movementEntry } = entry;
      const contribution = getContribution(movementEntry);
      if (!contribution) continue;
      const allowDescription =
        isAdmin(currentViewer) || (entry.user_id === viewer.id && entry.type !== 'transfer');
      rows.push({
        date: entry.date,
        amount: minorUnitsToPresentation(contribution.cents),
        kind: contribution.kind,
        description: allowDescription ? entry.description : null,
      });
    }
    return {
      total: activity?.total ?? null,
      contributionCount: activity?.contributionCount ?? null,
      rows,
      categoryLabel: target.category?.label ?? formatCategoryFallback(target.identity),
      perspective: memberId ? ('personalScope' as const) : ('groupScope' as const),
      next:
        scanned && scanned < candidates.length
          ? writeContributionCursor(candidates[scanned - 1]!, cursorScope)
          : null,
    };
  });
}
