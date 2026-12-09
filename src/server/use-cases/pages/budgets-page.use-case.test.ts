import type { Budget, BudgetPeriod } from '@/lib/types';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('next/cache', () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

vi.mock('../budgets/get-budgets.use-case', () => ({
  getBudgetsByGroupUseCase: vi.fn(),
}));

vi.mock('../budget-periods/get-active-budget-periods-for-users.use-case', () => ({
  getActiveBudgetPeriodsForUsersUseCase: vi.fn(),
}));

vi.mock('../transactions/get-transactions.use-case', () => ({
  getTransactionsByGroupUseCase: vi.fn(),
  getFinancialLedgerUseCase: vi.fn(),
}));

vi.mock('@/server/request-cache/services', () => ({
  getAccountsByGroupDeduped: vi.fn(),
  getAllCategoriesDeduped: vi.fn(),
  getGroupUsersByGroupIdDeduped: vi.fn(),
}));

import { getBudgetsByGroupUseCase } from '../budgets/get-budgets.use-case';
import { getActiveBudgetPeriodsForUsersUseCase } from '../budget-periods/get-active-budget-periods-for-users.use-case';
import {
  getTransactionsByGroupUseCase,
  getFinancialLedgerUseCase,
} from '../transactions/get-transactions.use-case';
import {
  getAccountsByGroupDeduped,
  getAllCategoriesDeduped,
  getGroupUsersByGroupIdDeduped,
} from '@/server/request-cache/services';
import { getBudgetsPageData } from './budgets-page.use-case';

const admin = {
  id: 'u1',
  name: 'Alex',
  email: 'alex@example.com',
  role: 'admin',
  group_id: 'g1',
  created_at: '2024-01-01',
  updated_at: '2024-01-01',
} as never;

const definition = {
  id: 'b1',
  user_id: 'u1',
  group_id: 'g1',
  amount: 100,
  categories: ['food'],
} as Budget;
const open = {
  id: 'p1',
  user_id: 'u1',
  group_id: 'g1',
  is_active: true,
  start_date: '2024-01-01',
  end_date: null,
} as BudgetPeriod;

describe('getBudgetsPageData', () => {
  beforeEach(() => {
    vi.mocked(getFinancialLedgerUseCase).mockReset().mockResolvedValue([]);
    vi.mocked(getGroupUsersByGroupIdDeduped).mockResolvedValue([admin]);
    vi.mocked(getBudgetsByGroupUseCase).mockResolvedValue([]);
    vi.mocked(getAccountsByGroupDeduped).mockResolvedValue([]);
    vi.mocked(getAllCategoriesDeduped).mockResolvedValue([]);
    vi.mocked(getActiveBudgetPeriodsForUsersUseCase).mockResolvedValue({ u1: null });
    vi.mocked(getTransactionsByGroupUseCase).mockResolvedValue({
      data: [],
      total: 0,
      hasMore: false,
    });
  });

  it('omits raw transactions from the page DTO', async () => {
    const result = await getBudgetsPageData('g1', admin);
    expect(result).not.toHaveProperty('transactions');
  });

  it('does not compute a chart or scan a synthetic month for an inactive owner with saved budgets', async () => {
    vi.mocked(getBudgetsByGroupUseCase).mockResolvedValue([definition]);
    const result = await getBudgetsPageData('g1', admin);
    expect(result.budgets).toEqual([definition]);
    expect(result.budgetsByUser.u1).toMatchObject({ budgets: [], totalBudget: 0 });
    expect(result.chartViewModelsByUser).not.toHaveProperty('u1');
    expect(getFinancialLedgerUseCase).not.toHaveBeenCalled();
  });

  it('propagates an interrupted complete ledger scan instead of showing partial totals', async () => {
    vi.mocked(getActiveBudgetPeriodsForUsersUseCase).mockResolvedValue({ u1: open });
    vi.mocked(getFinancialLedgerUseCase).mockRejectedValue(new Error('Ledger unavailable'));
    await expect(getBudgetsPageData('g1', admin)).rejects.toThrow('Ledger unavailable');
  });
});
