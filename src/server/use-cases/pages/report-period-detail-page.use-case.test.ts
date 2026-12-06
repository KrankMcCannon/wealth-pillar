import type { FinancialLedgerRow } from '@/server/ledger/aggregate';
import type { Account, Budget, BudgetPeriod, Category, Transaction, User } from '@/lib/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
}));

vi.mock('@/server/repositories/budget-periods.repository', () => ({
  BudgetPeriodsRepository: {
    findById: vi.fn(),
    findActiveByUser: vi.fn(),
    findPredecessors: vi.fn(),
  },
}));

vi.mock('@/server/repositories/users.repository', () => ({
  UsersRepository: {
    findById: vi.fn(),
  },
}));

vi.mock('@/server/request-cache/services', () => ({
  getAllCategoriesDeduped: vi.fn(),
}));

vi.mock('../budgets/get-budgets.use-case', () => ({
  getBudgetsByUserUseCase: vi.fn(),
}));

vi.mock('@/server/repositories/transactions.repository', () => ({
  TransactionsRepository: { aggregateByGroup: vi.fn(), getByGroup: vi.fn() },
}));
vi.mock('@/server/repositories/db-executor', () => ({
  consistentFinancialRead: (work: (executor: object) => unknown) => work({}),
}));
vi.mock('@/server/repositories/accounts.repository', () => ({
  AccountsRepository: { findByGroup: vi.fn() },
}));

import { BudgetPeriodsRepository } from '@/server/repositories/budget-periods.repository';
import { UsersRepository } from '@/server/repositories/users.repository';
import { getAllCategoriesDeduped } from '@/server/request-cache/services';
import { notFound } from 'next/navigation';
import { getBudgetsByUserUseCase } from '../budgets/get-budgets.use-case';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { getReportPeriodDetailPageData } from './report-period-detail-page.use-case';

function mockPeriodIndex(periods: BudgetPeriod[]) {
  vi.mocked(BudgetPeriodsRepository.findActiveByUser).mockResolvedValue(
    periods.find((period) => period.is_active) ?? null
  );
  vi.mocked(BudgetPeriodsRepository.findPredecessors).mockImplementation(
    async (_, __, start, currentId) =>
      periods
        .filter((period) => period.id !== currentId && String(period.start_date) <= start)
        .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)))
        .slice(0, 2)
  );
}

const owner = {
  id: 'user-1',
  name: 'Owner',
  email: 'owner@example.com',
  role: 'admin',
  group_id: 'group-1',
  created_at: '2024-01-01',
  updated_at: '2024-01-01',
} as User;

const member = {
  ...owner,
  id: 'user-2',
  role: 'member',
} as User;

function closedPeriod(overrides: Partial<BudgetPeriod> = {}): BudgetPeriod {
  return {
    id: 'closed-1',
    user_id: 'user-1',
    group_id: 'group-1',
    start_date: '2024-05-01',
    end_date: '2024-05-31',
    is_active: false,
    spendable_spent: 40,
    reserve_saved: 0,
    category_spending: { food: 40 },
    snapshot_at: '2024-05-31T00:00:00.000Z',
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

function previousPeriod(): BudgetPeriod {
  return closedPeriod({
    id: 'older',
    start_date: '2024-04-01',
    end_date: '2024-04-30',
    category_spending: {},
    spendable_spent: 0,
  });
}

function activePeriod(): BudgetPeriod {
  return {
    id: 'active-1',
    user_id: 'user-1',
    group_id: 'group-1',
    start_date: '2024-06-01',
    end_date: null,
    is_active: true,
    created_at: '',
    updated_at: '',
  };
}

const payroll: Account = {
  id: 'a-spend',
  name: 'Payroll',
  type: 'payroll',
  user_ids: ['user-1'],
  group_id: 'group-1',
  balance: 300,
  liquidity: 'spendable',
  created_at: '',
  updated_at: '',
};

const foodBudget: Budget = {
  id: 'b1',
  description: 'Food',
  amount: 200,
  type: 'monthly',
  icon: null,
  categories: ['food'],
  user_id: 'user-1',
  group_id: 'group-1',
  created_at: '',
  updated_at: '',
};

const foodCategory: Category = {
  id: 'cat-food',
  key: 'food',
  label: 'Food',
  icon: 'cart',
  color: '#00aa00',
  group_id: 'group-1',
  created_at: '',
  updated_at: '',
};

function tx(overrides: Partial<Transaction> = {}): FinancialLedgerRow {
  return {
    id: 't1',
    transaction_count: 1,
    description: '',
    amount: 40,
    type: 'expense',
    category: 'food',
    date: '2024-05-10',
    user_id: 'user-1',
    account_id: 'a-spend',
    to_account_id: null,
    frequency: 'once',
    recurring_series_id: null,
    group_id: 'group-1',
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

describe('getReportPeriodDetailPageData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPeriodIndex([]);
    vi.mocked(UsersRepository.findById).mockResolvedValue(owner as never);
    vi.mocked(AccountsRepository.findByGroup).mockResolvedValue([payroll]);
    vi.mocked(getBudgetsByUserUseCase).mockResolvedValue([foodBudget]);
    vi.mocked(getAllCategoriesDeduped).mockResolvedValue([foodCategory]);
    vi.mocked(TransactionsRepository.aggregateByGroup).mockResolvedValue([tx()]);
    vi.mocked(TransactionsRepository.getByGroup).mockResolvedValue({
      data: [tx()],
      hasMore: false,
      total: 0,
    });
  });

  it('returns summary and edit flags for the latest closed period without rewind', async () => {
    const closed = closedPeriod({ budgets_snapshot: [foodBudget] });
    const previous = previousPeriod();
    const active = activePeriod();
    vi.mocked(BudgetPeriodsRepository.findById).mockResolvedValue(closed);
    mockPeriodIndex([closed, previous, active]);

    const data = await getReportPeriodDetailPageData('group-1', 'closed-1', owner);

    expect(data.periodId).toBe('closed-1');
    expect(data.summary.isOpen).toBe(false);
    expect(data.isLatestClosed).toBe(true);
    expect(data.canRewind).toBe(false);
    expect(data.previousPeriodId).toBeNull();
    expect(data.categoryRows[0]).toMatchObject({ key: 'food', name: 'Food', total: 40 });
    expect(data.storedAmounts.spendableSpent).toBe(40);
    expect(data.periodBudgets).toEqual([foodBudget]);
    expect(data.budgetProgress[0]).toMatchObject({ id: 'b1', amount: 200, spent: 40 });
    const [, window] = vi.mocked(TransactionsRepository.aggregateByGroup).mock.calls[0]!;
    const { startDate: start, endDate: end } = window!;
    expect(start!.toISOString()).toBe('2024-04-30T22:00:00.000Z');
    expect(end!.toISOString()).toBe('2024-05-31T21:59:59.999Z');
  });

  it('does not attach comparison, activity or saved rows to the summary', async () => {
    const closed = closedPeriod({ budgets_snapshot: [foodBudget] });
    vi.mocked(BudgetPeriodsRepository.findById).mockResolvedValue(closed);
    mockPeriodIndex([closed, previousPeriod(), activePeriod()]);
    const result = await getReportPeriodDetailPageData('group-1', 'closed-1', owner, {
      view: 'overview',
    });
    expect(result.summary.spendableSpent).toBe(40);
    expect(result.categoryRows).toEqual([]);
    expect(result.cycleComparisons).toEqual([]);
    expect(result.frozenEnvelopes).toBeNull();
    expect(result.liveContributions).toBeNull();
    expect(BudgetPeriodsRepository.findPredecessors).not.toHaveBeenCalled();
  });

  it('keeps activity scoped and does not read other cycles or management state', async () => {
    const closed = closedPeriod({ budgets_snapshot: [foodBudget] });
    vi.mocked(BudgetPeriodsRepository.findById).mockResolvedValue(closed);
    mockPeriodIndex([closed, previousPeriod(), activePeriod()]);
    const result = await getReportPeriodDetailPageData('group-1', 'closed-1', owner, {
      view: 'activity',
    });
    expect(result.categoryRows[0]).toMatchObject({ key: 'food', total: 40 });
    expect(result.periodBudgets).toEqual([]);
    expect(result.budgetProgress).toEqual([]);
    expect(BudgetPeriodsRepository.findPredecessors).not.toHaveBeenCalled();
    expect(BudgetPeriodsRepository.findActiveByUser).not.toHaveBeenCalled();
  });

  it('does not surface live envelopes when a closed period has no snapshot', async () => {
    const closed = closedPeriod();
    vi.mocked(BudgetPeriodsRepository.findById).mockResolvedValue(closed);
    mockPeriodIndex([closed, previousPeriod(), activePeriod()]);

    const data = await getReportPeriodDetailPageData('group-1', 'closed-1', owner);

    expect(data.periodBudgets).toEqual([]);
    expect(data.budgetProgress).toEqual([]);
    expect(data.summary.allocated).toBe(0);
  });

  it('uses the same spent for leftover, ranking, and envelope cards', async () => {
    const foodA = { ...foodBudget, id: 'b1', amount: 200, categories: ['food'] };
    const foodB = {
      ...foodBudget,
      id: 'b2',
      description: 'Also food',
      amount: 100,
      categories: ['food'],
    };
    const closed = closedPeriod({
      budgets_snapshot: [foodA, foodB],
      spendable_spent: 80,
      category_spending: { food: 40 },
    });
    vi.mocked(BudgetPeriodsRepository.findById).mockResolvedValue(closed);
    mockPeriodIndex([closed, previousPeriod(), activePeriod()]);

    const data = await getReportPeriodDetailPageData('group-1', 'closed-1', owner);

    const cardSpent = data.budgetProgress.reduce((sum, row) => sum + row.spent, 0);
    expect(data.summary.spendableSpent).toBe(80);
    expect(data.summary.allocated).toBe(300);
    expect(cardSpent).toBe(80);
    expect(data.liveAmounts.spendableSpent).toBe(80);
    expect(data.categoryRows[0]).toMatchObject({ key: 'food', total: 40 });
  });

  it('returns rewind flags for the persisted active period', async () => {
    const closed = closedPeriod();
    const previous = previousPeriod();
    const active = activePeriod();
    vi.mocked(BudgetPeriodsRepository.findById).mockResolvedValue(active);
    mockPeriodIndex([closed, previous, active]);

    const data = await getReportPeriodDetailPageData('group-1', 'active-1', owner);

    expect(data.periodId).toBe('active-1');
    expect(data.summary.isOpen).toBe(true);
    expect(data.isLatestClosed).toBe(false);
    expect(data.canRewind).toBe(true);
    expect(data.previousPeriodId).toBe('closed-1');
  });

  it('does not flag snapshot drift on an open period with leftover saved totals', async () => {
    const closed = closedPeriod();
    const previous = previousPeriod();
    const active = {
      ...activePeriod(),
      snapshot_at: '2024-08-27T00:00:00.000Z',
      spendable_spent: 2039.49,
      category_spending: { food: 10 },
    };
    vi.mocked(BudgetPeriodsRepository.findById).mockResolvedValue(active);
    mockPeriodIndex([closed, previous, active]);

    const data = await getReportPeriodDetailPageData('group-1', 'active-1', owner);

    expect(data.summary.isOpen).toBe(true);
    expect(data.snapshotMatchesLive).toBe(true);
  });

  it('calls notFound when a member loads another user period', async () => {
    const closed = closedPeriod();
    vi.mocked(BudgetPeriodsRepository.findById).mockResolvedValue(closed);
    mockPeriodIndex([closed, previousPeriod(), activePeriod()]);

    await expect(getReportPeriodDetailPageData('group-1', 'closed-1', member)).rejects.toThrow(
      'NOT_FOUND'
    );
    expect(notFound).toHaveBeenCalled();
  });

  it('links only the live category and keeps the saved amount separate', async () => {
    const closed = closedPeriod({
      budgets_snapshot: [foodBudget],
      spendable_spent: 70,
      category_spending: { food: 70 },
    });
    vi.mocked(BudgetPeriodsRepository.findById).mockResolvedValue(closed);
    mockPeriodIndex([closed]);
    const data = await getReportPeriodDetailPageData('group-1', closed.id, owner, {
      category: 'food',
    });
    expect(data.hasSavedSnapshot).toBe(true);
    expect(data.storedAmounts.categorySpending).toEqual({ food: 70 });
    expect(data.liveAmounts.categorySpending).toEqual({ food: 40 });
    expect(data.liveContributions?.rows).toEqual([
      { date: '2024-05-10', category: 'food', amount: 40, kind: 'expense' },
    ]);
    expect(data.snapshotMatchesLive).toBe(false);
  });

  it('calls notFound for a synthetic period id', async () => {
    await expect(
      getReportPeriodDetailPageData('group-1', 'active-generated-user-1', owner)
    ).rejects.toThrow('NOT_FOUND');
    expect(BudgetPeriodsRepository.findById).not.toHaveBeenCalled();
  });
});
