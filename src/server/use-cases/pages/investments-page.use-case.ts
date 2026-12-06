import { withDatabaseOperation } from '@/server/db/telemetry';
import { cacheLife, cacheTag } from 'next/cache';
import { notFound } from 'next/navigation';
import { isAdmin } from '@/lib/utils/permissions';
import type { User } from '@/lib/types';
import type { TimeSeriesEntry } from '@/lib/types/market-data.types';
import { withTimeout } from '@/lib/utils/with-timeout';
import { AvailableSharesRepository } from '@/server/repositories/available-shares.repository';
import {
  buildSeriesIndex,
  getCloseForDate,
  validSeriesValues,
} from '@/lib/types/market-data.types';
import { conversionSymbol } from '../investments/currency-conversion';
import { getMarketDataUseCase } from '../market-data/market-data.use-cases';
import {
  getInvestmentsOverviewUseCase,
  resolveInvestmentsTargetUserIds,
} from '../investments/investment.use-cases';
import type {
  AssetAllocationSlice,
  EnrichedInvestment,
  InvestmentListItem,
  PortfolioSummary,
} from '../investments/investment.types';
import { scopeInvestmentsPageData } from '@/server/permissions/scope-page-data';

export interface InvestmentsPageQuery {
  user?: string;
  index?: string;
  view?: InvestmentPageView;
}

export type InvestmentPageView = 'overview' | 'analysis';

export interface InvestmentsPageData {
  summary: PortfolioSummary;
  investedAllocation: AssetAllocationSlice[];
  marketValueAllocation: AssetAllocationSlice[] | null;
  portfolioHistory: { date: string; value: number }[];
  marketDataUpdatedAt: string | null;
  indexData: TimeSeriesEntry[];
  currentIndex: string;
  holdings: InvestmentListItem[];
  userScope: string;
}

function mapOverviewToHoldings(rows: EnrichedInvestment[]): InvestmentListItem[] {
  return [...rows]
    .sort((a, b) => {
      const ta = new Date(a.created_at ?? 0).getTime();
      const tb = new Date(b.created_at ?? 0).getTime();
      if (tb !== ta) return tb - ta;
      return b.id.localeCompare(a.id);
    })
    .map((row) => ({
      id: row.id,
      name: row.name,
      symbol: row.symbol,
      amount: row.amount,
      shares_acquired: row.shares_acquired,
      currency: row.currency,
      tax_paid: row.tax_paid,
      totalPaid: row.totalPaid,
      net_earn: row.net_earn,
      currentPrice: row.currentPrice,
      priceDate: row.priceDate,
      currentValue: row.currentValue,
      totalGain: row.totalGain,
      created_at: row.created_at,
    }));
}

async function getCachedInvestmentsPageData(
  groupId: string,
  targetUserIds: string[],
  indexSymbol: string,
  userScope: string,
  view: InvestmentPageView
): Promise<InvestmentsPageData> {
  'use cache';
  cacheLife('minutes');
  cacheTag(`group:${groupId}:investments`);

  const includeHistory = view === 'analysis';
  const [overview, indexData] = await Promise.all([
    getInvestmentsOverviewUseCase(targetUserIds, { includeHistory }),
    includeHistory
      ? withTimeout(getBenchmarkInEuro(indexSymbol), 1500, [] as TimeSeriesEntry[])
      : [],
  ]);

  return {
    summary: overview.summary,
    investedAllocation: includeHistory ? overview.investedAllocation : [],
    marketValueAllocation: includeHistory ? overview.marketValueAllocation : null,
    portfolioHistory: includeHistory ? overview.portfolioHistory : [],
    marketDataUpdatedAt: overview.marketDataUpdatedAt,
    indexData,
    currentIndex: indexSymbol,
    holdings: includeHistory ? [] : mapOverviewToHoldings(overview.investments),
    userScope,
  };
}

export async function getInvestmentsPageData(
  groupId: string,
  query: InvestmentsPageQuery,
  currentUser: User,
  groupUserIds: string[]
): Promise<InvestmentsPageData> {
  const admin = isAdmin(currentUser);
  const userScope = admin ? query.user?.trim() || 'all' : currentUser.id;
  const visibleUsers = [...new Set([currentUser.id, ...groupUserIds])];
  if (
    currentUser.group_id !== groupId ||
    (admin && userScope !== 'all' && !visibleUsers.includes(userScope))
  ) {
    notFound();
  }
  const view = query.view ?? 'overview';
  const rawIndex = query.index?.trim().toUpperCase();
  const indexSymbol = view === 'analysis' && rawIndex && rawIndex.length <= 64 ? rawIndex : 'IVV';
  const targetUserIds = resolveInvestmentsTargetUserIds(currentUser, visibleUsers, userScope);

  const data = await withDatabaseOperation('investments', () =>
    getCachedInvestmentsPageData(groupId, targetUserIds, indexSymbol, userScope, view)
  );

  return scopeInvestmentsPageData(data, currentUser);
}

async function getBenchmarkInEuro(symbol: string): Promise<TimeSeriesEntry[]> {
  const instrument = await AvailableSharesRepository.findBySymbol(symbol);
  if (!instrument?.currency) return [];
  const prices = validSeriesValues(await getMarketDataUseCase(symbol));
  if (instrument.currency === 'EUR') return prices;
  const pair = conversionSymbol(instrument.currency);
  if (!pair) return [];
  const index = buildSeriesIndex([{ symbol: pair, data: await getMarketDataUseCase(pair) }]);
  return prices.flatMap((point) => {
    const rate = getCloseForDate(index[pair], point.datetime);
    return rate == null ? [] : [{ ...point, close: Number(point.close) * rate }];
  });
}
