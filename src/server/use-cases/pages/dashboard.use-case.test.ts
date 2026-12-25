import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Account, Budget, BudgetPeriod, RecurringTransactionSeries, User } from '@/lib/types';
import { getDashboardSections } from './dashboard.use-case';
import { getBudgetsPageData } from './budgets-page.use-case';
import { getActiveBudgetPeriodsForUsersUseCase } from '../budget-periods/get-active-budget-periods-for-users.use-case';
import { getSeriesByGroupUseCase } from '../recurring/recurring.use-cases';
import { getFinancialLedgerUseCase } from '../transactions/get-transactions.use-case';
import { getBudgetsByGroupUseCase } from '../budgets/get-budgets.use-case';
import {
  getAccountsByGroupDeduped,
  getAllCategoriesDeduped,
  getGroupUsersByGroupIdDeduped,
} from '@/server/request-cache/services';
import { RecentActivityRepository } from '@/server/repositories/recent-activity.repository';

vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock('../budget-periods/get-active-budget-periods-for-users.use-case', () => ({
  getActiveBudgetPeriodsForUsersUseCase: vi.fn(),
}));
vi.mock('../recurring/recurring.use-cases', () => ({ getSeriesByGroupUseCase: vi.fn() }));
vi.mock('../transactions/get-transactions.use-case', () => ({
  getFinancialLedgerUseCase: vi.fn(),
}));
vi.mock('../budgets/get-budgets.use-case', () => ({ getBudgetsByGroupUseCase: vi.fn() }));
vi.mock('@/server/repositories/recent-activity.repository', () => ({
  RecentActivityRepository: { byGroupScopes: vi.fn() },
}));
vi.mock('@/server/request-cache/services', () => ({
  getAccountsByGroupDeduped: vi.fn(),
  getAllCategoriesDeduped: vi.fn(),
  getGroupUsersByGroupIdDeduped: vi.fn(),
}));

const member = { id: 'u1', name: 'Alex', role: 'member', group_id: 'g1' } as User;
const admin = { ...member, role: 'admin' } as User;
const peer = { ...member, id: 'u2', name: 'Sam' };
const account = {
  id: 'a1',
  balance: 500,
  type: 'payroll',
  user_ids: ['u1'],
  group_id: 'g1',
} as Account;
const reserve = { ...account, id: 'a2', balance: 200, type: 'savings' } as Account;
const privatePeer = { ...account, id: 'a3', balance: 900, user_ids: ['u2'] };
const shared = { ...account, id: 'a4', balance: 50, user_ids: ['u1', 'u2'] };
const active = {
  id: 'p1',
  user_id: 'u1',
  group_id: 'g1',
  start_date: '2023-01-01',
  end_date: null,
  is_active: true,
  created_at: '',
  updated_at: '',
} as BudgetPeriod;
const food = {
  id: 'b1',
  description: 'Food',
  amount: 3000,
  type: 'monthly',
  categories: ['food'],
  user_id: 'u1',
  group_id: 'g1',
  created_at: '',
  updated_at: '',
} as Budget;

function settle(slices: ReturnType<typeof getDashboardSections>) {
  return Promise.allSettled(Object.values(slices));
}

describe('Home reads', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAccountsByGroupDeduped).mockResolvedValue([account, reserve, privatePeer, shared]);
    vi.mocked(getGroupUsersByGroupIdDeduped).mockResolvedValue(
      [admin, peer].map((user) => ({
        ...user,
        name: user.name ?? '',
        email: '',
        deleted_at: null,
        historical_name: null,
        deleted_clerk_hash: null,
        created_at: null,
        updated_at: null,
      }))
    );
    vi.mocked(getActiveBudgetPeriodsForUsersUseCase).mockResolvedValue({ u1: active, u2: null });
    vi.mocked(getBudgetsByGroupUseCase).mockResolvedValue([food]);
    vi.mocked(getFinancialLedgerUseCase).mockResolvedValue([]);
    vi.mocked(getSeriesByGroupUseCase).mockResolvedValue([]);
    vi.mocked(getAllCategoriesDeduped).mockResolvedValue([]);
    vi.mocked(RecentActivityRepository.byGroupScopes).mockResolvedValue({
      all: [],
      byUserId: { u1: [] },
    });
  });

  it('does not make the balance wait for an unfinished or failed budget ledger', async () => {
    const ledger = Promise.withResolvers<never[]>();
    vi.mocked(getFinancialLedgerUseCase).mockReturnValue(ledger.promise);
    const sections = getDashboardSections('g1', member);
    const all = settle(sections);
    expect(await sections.balances).toMatchObject({
      spendableBalanceAll: 550,
      reserveBalanceAll: 200,
      accountBalances: { a1: 500, a2: 200, a4: 50 },
    });
    expect((await sections.balances).accountBalances).not.toHaveProperty('a3');
    expect(getGroupUsersByGroupIdDeduped).not.toHaveBeenCalled();
    expect(getAllCategoriesDeduped).not.toHaveBeenCalled();
    ledger.reject(new Error('ledger unavailable'));
    await expect(sections.budgets).rejects.toThrow('ledger unavailable');
    await expect(sections.recent).resolves.toBeDefined();
    await all;
  });

  it('scopes budgets, upcoming and recent to a member with no group activity query', async () => {
    const series = { id: 'peer', user_ids: ['u2'] } as RecurringTransactionSeries;
    vi.mocked(getSeriesByGroupUseCase).mockResolvedValue([series]);
    const sections = getDashboardSections('g1', member);
    await settle(sections);
    expect(Object.keys((await sections.budgets).byUserId)).toEqual(['u1']);
    expect(await sections.upcoming).toEqual({ all: [], byUserId: { u1: [] } });
    expect(getActiveBudgetPeriodsForUsersUseCase).toHaveBeenCalledWith(['u1']);
    expect(RecentActivityRepository.byGroupScopes).toHaveBeenCalledExactlyOnceWith(
      'g1',
      ['u1'],
      [account, reserve, privatePeer, shared],
      { includeGroup: false, today: expect.any(String) }
    );
  });

  it('counts shared accounts once in the group and correctly in each perspective', async () => {
    const sections = getDashboardSections('g1', admin);
    await settle(sections);
    expect(await sections.balances).toMatchObject({
      spendableBalanceAll: 1450,
      spendableByUserId: { u1: 550, u2: 950 },
    });
    expect(RecentActivityRepository.byGroupScopes).toHaveBeenCalledWith(
      'g1',
      ['u1', 'u2'],
      expect.any(Array),
      { includeGroup: true, today: expect.any(String) }
    );
  });

  it('does not scan the ledger for inactive budget periods', async () => {
    vi.mocked(getActiveBudgetPeriodsForUsersUseCase).mockResolvedValue({ u1: null });
    const sections = getDashboardSections('g1', member);
    await settle(sections);
    expect(await sections.budgets).toEqual({ all: [], byUserId: { u1: [] } });
    expect(getFinancialLedgerUseCase).not.toHaveBeenCalled();
  });

  it('reconciles with Budget on the complete active ledger, independent of recent activity', async () => {
    const ledger = Array.from({ length: 2500 }, () => ({
      transaction_count: 1,
      amount: 1,
      type: 'expense' as const,
      category: 'food',
      date: '2023-06-10',
      user_id: 'u1',
      account_id: 'a1',
    }));
    vi.mocked(getFinancialLedgerUseCase).mockResolvedValue(ledger);
    const sections = getDashboardSections('g1', admin);
    await settle(sections);
    const budgets = await getBudgetsPageData('g1', admin);
    expect(budgets.budgetsByUser.u1?.totalSpent).toBe(2500);
    expect((await sections.budgets).all[0]).toMatchObject({
      id: 'b1',
      remaining: budgets.budgetsByUser.u1?.totalRemaining,
      percentage: (2500 / 3000) * 100,
    });
  });

  it('rejects a foreign group before starting any read', () => {
    expect(() => getDashboardSections('other', member)).toThrow('NOT_FOUND');
    expect(getAccountsByGroupDeduped).not.toHaveBeenCalled();
  });
});
