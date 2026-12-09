import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Budget, BudgetPeriod, Account, User } from '@/lib/types';
import type { LedgerEntry } from '@/server/ledger/aggregate';
import { financialDateKey } from '@/lib/utils/financial-date';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
}));
vi.mock('@/server/repositories/budgets.repository', () => ({
  BudgetsRepository: { getById: vi.fn() },
}));
vi.mock('@/server/repositories/budget-periods.repository', () => ({
  BudgetPeriodsRepository: {
    findActiveByUser: vi.fn(),
    findPredecessors: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('@/server/repositories/accounts.repository', () => ({
  AccountsRepository: { findByGroup: vi.fn() },
}));
vi.mock('@/server/repositories/transactions.repository', () => ({
  TransactionsRepository: { aggregateByGroup: vi.fn(), getByGroup: vi.fn() },
}));
vi.mock('@/server/repositories/db-executor', () => ({
  consistentFinancialRead: (work: (executor: object) => unknown) => work({}),
}));
vi.mock('@/server/request-cache/services', () => ({
  getAllCategoriesDeduped: vi.fn().mockResolvedValue([]),
}));

import { BudgetsRepository } from '@/server/repositories/budgets.repository';
import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';
import { getBudgetDetailPageData } from './budget-detail-page.use-case';
import { readBudgetContributionPage } from '../budgets/budget-contributions.logic';

const budget: Budget = {
  id: 'budget-1',
  user_id: 'owner',
  group_id: 'group',
  description: 'Food',
  amount: 500,
  icon: 'cart',
  type: 'monthly',
  categories: ['food', 'transport'],
  created_at: '2024-01-01',
  updated_at: '2024-01-01',
};
const owner = { id: 'owner', role: 'member', group_id: 'group' } as User;
const now = financialDateKey(new Date());
function row(overrides: Partial<LedgerEntry> = {}) {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    created_at: now + 'T12:30:25.123456Z',
    description: 'Market',
    account_id: 'account-owner',
    user_id: 'owner',
    group_id: 'group',
    date: now,
    category: 'food',
    amount: '100.00',
    type: 'expense',
    to_account_id: null,
    ...overrides,
  } as LedgerEntry;
}
const ownAccount = {
  id: 'account-owner',
  user_ids: ['owner'],
  type: 'payroll',
  liquidity: 'spendable',
} as Account;
const reserve = {
  id: 'account-reserve',
  user_ids: ['owner'],
  type: 'savings',
  liquidity: 'reserve',
} as Account;
const privatePeer = {
  id: 'account-private',
  user_ids: ['peer'],
  type: 'payroll',
  liquidity: 'spendable',
} as Account;

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.stubEnv('CLERK_SECRET_KEY', 'test-budget-cursor-key');
  vi.clearAllMocks();
  vi.mocked(BudgetsRepository.getById).mockResolvedValue(budget);
  vi.mocked(BudgetPeriodsRepository.findActiveByUser).mockResolvedValue({
    id: 'active',
    user_id: 'owner',
    group_id: 'group',
    start_date: now,
    end_date: null,
    is_active: true,
  } as BudgetPeriod);
  vi.mocked(AccountsRepository.findByGroup).mockResolvedValue([ownAccount, reserve, privatePeer]);
  vi.mocked(TransactionsRepository.aggregateByGroup).mockResolvedValue([]);
  vi.mocked(TransactionsRepository.getByGroup).mockResolvedValue({
    data: [],
    hasMore: false,
    total: 0,
  });
});

describe('budget detail financial parity and access', () => {
  it('does not expose current budget details or read the ledger without a live cycle', async () => {
    vi.mocked(BudgetPeriodsRepository.findActiveByUser).mockResolvedValue(null);
    await expect(getBudgetDetailPageData('group', budget.id, owner)).rejects.toThrow('NOT_FOUND');
    expect(TransactionsRepository.aggregateByGroup).not.toHaveBeenCalled();
    expect(AccountsRepository.findByGroup).not.toHaveBeenCalled();
  });

  it('counts exact signed legs including credits, incoming split and reserve without leaking raw rows', async () => {
    const rows = [
      row(),
      row({ type: 'income', amount: '20.09' }),
      row({
        type: 'transfer',
        user_id: 'peer',
        account_id: 'account-private',
        description: 'private description',
        to_account_id: ownAccount.id,
        amount: '30.50',
      }),
      row({ type: 'transfer', to_account_id: reserve.id, amount: '12.20', category: 'transport' }),
      row({ user_id: 'peer', account_id: 'account-private', amount: '993.00' }),
    ];
    vi.mocked(TransactionsRepository.aggregateByGroup).mockResolvedValue(
      rows.map((entry) => ({ ...entry, transaction_count: 1 }))
    );
    vi.mocked(TransactionsRepository.getByGroup).mockResolvedValue({
      data: rows,
      hasMore: false,
      total: 0,
    });
    const result = await getBudgetDetailPageData('group', budget.id, owner);
    expect(result.progress.spent).toBe(61.61);
    expect(result.contributionNet).toBe(61.61);
    expect(result.transactionCount).toBe(4);
    expect(result.categoryBreakdown.map((c) => [c.key, c.spent])).toEqual([
      ['food', 49.41],
      ['transport', 12.2],
    ]);
    expect(result.contributionRows).toEqual([
      {
        date: now,
        category: 'food',
        amount: 100,
        kind: 'expense',
        description: 'Market',
        editTargetId: '00000000-0000-0000-0000-000000000001',
      },
      {
        date: now,
        category: 'food',
        amount: -20.09,
        kind: 'income',
        description: 'Market',
        editTargetId: '00000000-0000-0000-0000-000000000001',
      },
      { date: now, category: 'food', amount: -30.5, kind: 'split_transfer' },
      { date: now, category: 'transport', amount: 12.2, kind: 'savings_transfer' },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/account-private|private description|993/);
    const [, options, executor] = vi.mocked(TransactionsRepository.getByGroup).mock.calls[0]!;
    expect(executor).toBe(vi.mocked(TransactionsRepository.aggregateByGroup).mock.calls[0]?.[2]);
    expect(options).not.toHaveProperty('userId');
  });

  it('keeps negative net and explicit floor distinct, with the selected category bound to SQL', async () => {
    const entry = row({ type: 'income', amount: '10.01' });
    vi.mocked(TransactionsRepository.aggregateByGroup).mockResolvedValue([
      { ...entry, transaction_count: 1 },
    ]);
    vi.mocked(TransactionsRepository.getByGroup).mockResolvedValue({
      data: [entry],
      hasMore: false,
      total: 0,
    });
    const result = await getBudgetDetailPageData('group', budget.id, owner, { category: 'food' });
    expect(result.selectedCategory).toBe('food');
    expect(result.contributionNet).toBe(-10.01);
    expect(result.progress.spent).toBe(0);
    expect(result.categoryBreakdown[0]?.spent).toBe(-10.01);
    expect(TransactionsRepository.getByGroup).toHaveBeenCalledWith(
      'group',
      expect.objectContaining({ categoryKeys: ['food'] }),
      expect.anything()
    );
  });

  it('authorizes group, ownership, category and cursor before reading transactions', async () => {
    await expect(getBudgetDetailPageData('other', budget.id, owner)).rejects.toThrow('NOT_FOUND');
    await expect(
      getBudgetDetailPageData('group', budget.id, { ...owner, id: 'peer' })
    ).rejects.toThrow('NOT_FOUND');
    await expect(
      getBudgetDetailPageData('group', budget.id, owner, { category: 'other' })
    ).rejects.toThrow('NOT_FOUND');
    await expect(
      getBudgetDetailPageData('group', budget.id, owner, { cursor: 'fake' })
    ).rejects.toThrow('NOT_FOUND');
    expect(TransactionsRepository.aggregateByGroup).not.toHaveBeenCalled();
    expect(TransactionsRepository.getByGroup).not.toHaveBeenCalled();
  });

  it('carries microsecond keyset boundaries without skipping matching rows', async () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      ...row(),
      id: '00000000-0000-0000-0000-' + String(20 - i).padStart(12, '0'),
    }));
    vi.mocked(TransactionsRepository.getByGroup).mockResolvedValueOnce({
      data: rows,
      hasMore: false,
      total: 0,
    });
    const page = await getBudgetDetailPageData('group', budget.id, owner);
    expect(page.contributionRows).toHaveLength(8);
    await getBudgetDetailPageData('group', budget.id, owner, { cursor: page.nextCursor! });
    expect(TransactionsRepository.getByGroup).toHaveBeenLastCalledWith(
      'group',
      expect.objectContaining({
        cursorAfter: { date: now, createdAt: rows[7]?.created_at, id: rows[7]?.id },
      }),
      expect.anything()
    );
    await expect(
      getBudgetDetailPageData('group', budget.id, owner, {
        cursor: page.nextCursor!,
        category: 'food',
      })
    ).rejects.toThrow('NOT_FOUND');
  });

  it('batches at most eight times and offers continuation through non-contributors', async () => {
    const unowned = row({ user_id: 'peer', account_id: 'account-private' });
    let i = 0;
    vi.mocked(TransactionsRepository.getByGroup).mockImplementation(async () => ({
      data: [{ ...unowned, id: '00000000-0000-0000-0000-' + String(++i).padStart(12, '0') }],
      hasMore: true,
      total: 0,
    }));
    const result = await readBudgetContributionPage({
      groupId: 'group',
      ownerId: 'owner',
      cursorScope: ['budget', 'group', 'owner', budget.id, 'food'],
      categoryKeys: ['food'],
      startDate: new Date(now),
      endDate: new Date(now),
      accounts: new Map(),
      executor: {} as never,
    });
    expect(result.rows).toEqual([]);
    expect(result.nextCursor).not.toBeNull();
    expect(TransactionsRepository.getByGroup).toHaveBeenCalledTimes(8);
  });
});
