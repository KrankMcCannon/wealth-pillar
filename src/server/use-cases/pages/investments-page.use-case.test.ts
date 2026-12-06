import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getInvestmentsPageData } from './investments-page.use-case';
import { AvailableSharesRepository } from '@/server/repositories/available-shares.repository';
import { getInvestmentsOverviewUseCase } from '../investments/investment.use-cases';
import type { User } from '@/lib/types';

vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('@/server/db/telemetry', () => ({
  withDatabaseOperation: (_operation: string, read: () => unknown) => read(),
}));
vi.mock('@/server/repositories/available-shares.repository', () => ({
  AvailableSharesRepository: { findBySymbol: vi.fn() },
}));
vi.mock('../investments/investment.use-cases', () => ({
  getInvestmentsOverviewUseCase: vi.fn(),
  resolveInvestmentsTargetUserIds: (viewer: User, users: string[], selected: string) =>
    viewer.role === 'member' ? [viewer.id] : selected === 'all' ? users : [selected],
}));
vi.mock('../market-data/market-data.use-cases', () => ({
  getMarketDataUseCase: vi.fn(),
}));

const viewer = { id: 'admin', role: 'admin', group_id: 'group-one' } as User;
const groupUsers = ['admin', 'peer'];

describe('portfolio read projections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getInvestmentsOverviewUseCase).mockResolvedValue({
      summary: {
        totalInvested: 100,
        totalTaxPaid: 0,
        totalPaid: 100,
        totalCurrentValue: 125,
        totalInitialValue: 100,
        totalReturn: 25,
        totalReturnPercent: 25,
      },
      investedAllocation: [{ symbol: 'AAA', value: 100 }],
      marketValueAllocation: [{ symbol: 'AAA', value: 125 }],
      investments: [
        {
          id: 'row',
          symbol: 'AAA',
          name: 'ETF',
          amount: 100,
          shares_acquired: 1,
          currency: 'EUR',
          tax_paid: 0,
          totalPaid: 100,
          net_earn: 0,
          priceDate: '2026-12-04',
          currentPrice: 125,
          currentValue: 125,
          totalGain: 25,
          created_at: new Date('2026-04-04'),
          updated_at: new Date('2026-04-04'),
          user_id: 'admin',
          currency_rate: 1,
          initialValue: 100,
        },
      ],
      marketDataUpdatedAt: '2026-12-04T00:00:00Z',
      portfolioHistory: [{ date: '2026-12-04', value: 125 }],
    });
    vi.mocked(AvailableSharesRepository.findBySymbol).mockResolvedValue(null);
  });

  it('does not fetch or serialize benchmark or analytics on the overview', async () => {
    const data = await getInvestmentsPageData('group-one', { index: 'QQQ' }, viewer, groupUsers);
    expect(AvailableSharesRepository.findBySymbol).not.toHaveBeenCalled();
    expect(getInvestmentsOverviewUseCase).toHaveBeenCalledWith(groupUsers, {
      includeHistory: false,
    });
    expect(data.portfolioHistory).toEqual([]);
    expect(data.investedAllocation).toEqual([]);
    expect(data.indexData).toEqual([]);
    expect(data.holdings[0]?.priceDate).toBe('2026-12-04');
  });

  it('gets analytics only for the selected member and does not send holdings to analysis', async () => {
    const data = await getInvestmentsPageData(
      'group-one',
      {
        view: 'analysis',
        index: 'QQQ',
        user: 'peer',
      },
      viewer,
      groupUsers
    );
    expect(AvailableSharesRepository.findBySymbol).toHaveBeenCalledWith('QQQ');
    expect(getInvestmentsOverviewUseCase).toHaveBeenCalledWith(['peer'], { includeHistory: true });
    expect(data.userScope).toBe('peer');
    expect(data.portfolioHistory).toHaveLength(1);
    expect(data.holdings).toEqual([]);
  });

  it('rejects unknown admin scopes and wrong groups before financial reads', async () => {
    await expect(
      getInvestmentsPageData('group-one', { user: 'outsider' }, viewer, groupUsers)
    ).rejects.toThrow('NOT_FOUND');
    await expect(getInvestmentsPageData('other-group', {}, viewer, groupUsers)).rejects.toThrow(
      'NOT_FOUND'
    );
    expect(getInvestmentsOverviewUseCase).not.toHaveBeenCalled();
    expect(AvailableSharesRepository.findBySymbol).not.toHaveBeenCalled();
  });

  it('does not apply a peer supplied by a normal member', async () => {
    const member: User = { ...viewer, id: 'member', role: 'member' };
    const data = await getInvestmentsPageData('group-one', { user: 'peer' }, member, groupUsers);
    expect(getInvestmentsOverviewUseCase).toHaveBeenCalledWith(['member'], {
      includeHistory: false,
    });
    expect(data.userScope).toBe('member');
  });
});
