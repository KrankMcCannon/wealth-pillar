import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { User } from '@/lib/types';
import { financialDateKey } from '@/lib/utils/financial-date';
import {
  getReportsPageContextUseCase,
  getReportWindowInputs,
  resolveYtdBudgetStart,
} from '../reports/reports.use-cases';
import { getReportsPageDataUseCase } from './reports-page.use-case';

vi.mock('@/server/repositories/db-executor', () => ({
  consistentFinancialRead: (work: (executor: object) => unknown) => work({}),
}));
vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock('../reports/reports.use-cases', () => ({
  getReportsPageContextUseCase: vi.fn(),
  getReportWindowInputs: vi.fn(),
  resolveYtdBudgetStart: vi.fn(() => null),
}));

const admin = { id: 'u1', role: 'admin', group_id: 'g1' } as User;
const member = { id: 'u2', role: 'member', group_id: 'g1' } as User;
const tx = (date: string, category: string, amount: string) => ({
  date,
  category,
  amount,
  type: 'expense' as const,
  account_id: 'a1',
  user_id: 'u1',
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-31T10:00:00Z'));
  vi.mocked(getReportsPageContextUseCase).mockResolvedValue({
    accounts: [],
    periods: [],
    categories: [],
    users: [admin, member] as never,
  });
  vi.mocked(getReportWindowInputs).mockResolvedValue([[], [], []]);
});
afterEach(() => vi.useRealTimers());

describe('Reports overview', () => {
  it('uses equal days in independent windows while retaining the whole month in the headline', async () => {
    vi.mocked(getReportWindowInputs).mockResolvedValueOnce([
      [
        tx('2026-03-01', 'food', '12.30'),
        tx('2026-03-01', 'fuel', '10.05'),
        tx('2026-03-01', 'rent', '700'),
      ],
      [
        tx('2026-02-01', 'food', '2.30'),
        tx('2026-02-01', 'other', '13.50'),
        tx('2026-02-01', 'rent', '700'),
      ],
      [
        tx('2026-03-01', 'food', '2.30'),
        tx('2026-03-01', 'fuel', '10.05'),
        tx('2026-03-01', 'rent', '700'),
      ],
    ]);
    const result = await getReportsPageDataUseCase('g1', ['u1', 'u2'], admin);
    expect(result.preset).toBe('monthly');
    expect(result.comparisonMode).toBe('toDate');
    expect(result.currentWindow).toEqual({ start: '2026-03-01', end: '2026-03-31' });
    expect(result.comparisonCurrentWindow).toEqual({ start: '2026-03-01', end: '2026-03-28' });
    expect(result.comparisonWindow).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(result.section.expenses).toBe(722.35);
    expect(result.section.topExpenses[0]?.id).toBe('rent');
    expect(result.comparison?.expenseDelta).toBe(-3.45);
    expect(result.comparison?.drivers.map(({ id, delta }) => [id, delta])).toEqual([
      ['other', -13.5],
      ['fuel', 10.05],
      ['food', 0],
      ['rent', 0],
    ]);
    expect(getReportsPageContextUseCase).toHaveBeenCalledWith('g1', undefined, false);
    const [, windows] = vi.mocked(getReportWindowInputs).mock.calls[0]!;
    expect(windows.map((window) => financialDateKey(window!.end))).toEqual([
      '2026-03-31',
      '2026-02-28',
      '2026-03-28',
    ]);
  });

  it('gets only one authorized perspective, ignoring a member-supplied peer', async () => {
    const result = await getReportsPageDataUseCase('g1', ['u1', 'u2'], member, {
      memberUserId: 'u1',
    });
    expect(result.scope).toBe('u2');
    expect(result).not.toHaveProperty('sections');
    expect(getReportsPageContextUseCase).toHaveBeenCalledWith('g1', ['u2'], false);
    expect(getReportWindowInputs).toHaveBeenCalledExactlyOnceWith(
      'g1',
      expect.any(Array),
      [],
      'u2'
    );
    await expect(getReportsPageDataUseCase('foreign', ['u2'], member)).rejects.toThrow('NOT_FOUND');
  });

  it('requires selected people to belong to the group and keeps custom dates exact', async () => {
    const result = await getReportsPageDataUseCase('g1', ['u1', 'u2'], admin, {
      preset: 'custom',
      customStart: '2024-05-20',
      customEnd: '2024-05-25',
      memberUserId: 'u2',
    });
    expect(result.scope).toBe('u2');
    expect(result.comparisonMode).toBe('previousRange');
    expect(result.currentWindow).toEqual({ start: '2024-05-20', end: '2024-05-25' });
    expect(result.comparisonWindow).toEqual({ start: '2024-05-14', end: '2024-05-19' });
    vi.mocked(getReportsPageContextUseCase).mockResolvedValueOnce({
      accounts: [],
      periods: [],
      categories: [],
      users: [admin] as never,
    });
    await expect(
      getReportsPageDataUseCase('g1', ['u2'], admin, { memberUserId: 'u2' })
    ).rejects.toThrow('NOT_FOUND');
  });

  it('keeps YTD budget anchored and limits comparison to equal civil days', async () => {
    vi.setSystemTime(new Date('2026-10-30T12:00:00Z'));
    vi.mocked(resolveYtdBudgetStart).mockReturnValueOnce(new Date('2025-12-15T12:00:00Z'));
    const result = await getReportsPageDataUseCase('g1', ['u1'], admin, { preset: 'ytd' });
    expect(result.currentWindow).toEqual({ start: '2025-12-15', end: '2026-10-30' });
    expect(result.comparisonWindow).toEqual({ start: '2024-12-15', end: '2025-10-30' });
    expect(getReportsPageContextUseCase).toHaveBeenCalledWith('g1', undefined, true);
  });
});

it('bounds the overview payload and never queries a prior window until comparison is opened', async () => {
  vi.mocked(getReportWindowInputs).mockResolvedValueOnce([
    ['food', 'fuel', 'rent', 'other'].map((category, i) =>
      tx('2026-03-01', category, String((i + 1) * 10))
    ),
  ]);
  const result = await getReportsPageDataUseCase('g1', ['u1', 'u2'], admin, { view: 'overview' });
  expect(result.section.topExpenses).toHaveLength(3);
  expect(result.categoryPreview).toEqual({ hasMore: true, positiveCents: '10000' });
  expect(result.comparison).toBeNull();
  const [, windows] = vi.mocked(getReportWindowInputs).mock.lastCall!;
  expect(windows.filter(Boolean)).toHaveLength(1);
});

it('loads the full ranking without querying a previous period on the category route', async () => {
  vi.mocked(getReportWindowInputs).mockResolvedValueOnce([
    ['food', 'fuel', 'rent', 'other'].map((category, i) =>
      tx('2026-03-01', category, String((i + 1) * 10))
    ),
  ]);
  const result = await getReportsPageDataUseCase('g1', ['u1', 'u2'], admin, { view: 'categories' });
  expect(result.section.topExpenses).toHaveLength(4);
  expect(result.categoryPreview).toBeUndefined();
  expect(result.comparison).toBeNull();
  expect(vi.mocked(getReportWindowInputs).mock.lastCall![1].filter(Boolean)).toHaveLength(1);
});

it('resolves date and member context for cycles without querying ledger windows', async () => {
  const result = await getReportsPageDataUseCase('g1', ['u1', 'u2'], member, {
    view: 'cycles',
    preset: 'custom',
    customStart: '2026-03-01',
    customEnd: '2026-03-10',
    memberUserId: 'u1',
  });
  expect(result.scope).toBe('u2');
  expect(result.currentWindow).toEqual({ start: '2026-03-01', end: '2026-03-10' });
  expect(result.comparison).toBeNull();
  expect(getReportWindowInputs).not.toHaveBeenCalled();
});
