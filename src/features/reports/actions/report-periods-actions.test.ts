import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadReportPeriodsAction } from './report-periods-actions';
import { getCurrentUser, getGroupUsers } from '@/lib/auth/cached-auth';
import {
  getReportsPeriodContextUseCase,
  getReportsPeriodSummariesUseCase,
} from '@/server/use-cases/reports/reports.use-cases';
import type { User } from '@/lib/types';

vi.mock('@/server/repositories/db-executor', () => ({
  consistentFinancialRead: (work: (executor: object) => unknown) => work({}),
}));
vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock('@/lib/auth/cached-auth', () => ({ getCurrentUser: vi.fn(), getGroupUsers: vi.fn() }));
vi.mock('@/server/use-cases/reports/reports.use-cases', () => ({
  getReportsPeriodContextUseCase: vi.fn(),
  getReportsPeriodSummariesUseCase: vi.fn(),
}));

const window = { start: '2026-10-01', end: '2026-10-30' };
const member = { id: 'u1', group_id: 'g1', role: 'member' } as User;

describe('loadReportPeriodsAction', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getCurrentUser).mockResolvedValue(member);
    vi.mocked(getReportsPeriodContextUseCase).mockResolvedValue({
      periods: [],
      accounts: [],
      budgets: [],
    });
    vi.mocked(getReportsPeriodSummariesUseCase).mockResolvedValue([
      { userId: 'u1' },
      { userId: 'u2' },
    ] as never);
  });
  it('denies anonymous callers before reading financial data', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    expect((await loadReportPeriodsAction(window)).data).toBeNull();
    expect(getReportsPeriodContextUseCase).not.toHaveBeenCalled();
  });
  it('rejects malformed and reversed ranges before reading financial data', async () => {
    for (const range of [
      { start: '2026-02-30', end: '2026-03-01' },
      { start: window.end, end: window.start },
    ])
      expect((await loadReportPeriodsAction(range)).data).toBeNull();
    expect(getReportsPeriodContextUseCase).not.toHaveBeenCalled();
  });
  it('derives the group from auth and returns only the member’s periods', async () => {
    const result = await loadReportPeriodsAction(window);
    expect(getGroupUsers).not.toHaveBeenCalled();
    expect(getReportsPeriodContextUseCase).toHaveBeenCalledWith('g1', ['u1'], expect.any(Object));
    expect(result.data).toEqual([{ userId: 'u1' }]);
  });
  it('allows admins to see their group, excluding unrelated users', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ ...member, role: 'admin' });
    vi.mocked(getGroupUsers).mockResolvedValue([
      member,
      { ...member, id: 'u2' },
      { ...member, id: 'u3', group_id: 'other' },
    ]);
    const result = await loadReportPeriodsAction(window);
    expect(getReportsPeriodContextUseCase).toHaveBeenCalledWith(
      'g1',
      ['u1', 'u2'],
      expect.any(Object)
    );
    expect(result.data).toHaveLength(2);
  });
  it('rejects a foreign scope before reading and restricts an admin request to one authorized member', async () => {
    expect((await loadReportPeriodsAction(window, 'u2')).data).toBeNull();
    expect(getReportsPeriodContextUseCase).not.toHaveBeenCalled();
    vi.mocked(getCurrentUser).mockResolvedValue({ ...member, role: 'admin' });
    vi.mocked(getGroupUsers).mockResolvedValue([
      member,
      { ...member, id: 'u2' },
      { ...member, id: 'u3', group_id: 'other' },
    ]);
    expect((await loadReportPeriodsAction(window, 'u3')).data).toBeNull();
    expect(getReportsPeriodContextUseCase).not.toHaveBeenCalled();
    expect((await loadReportPeriodsAction(window, 'u2')).data).toEqual([{ userId: 'u2' }]);
    expect(getReportsPeriodContextUseCase).toHaveBeenCalledWith('g1', ['u2'], expect.any(Object));
  });
});
