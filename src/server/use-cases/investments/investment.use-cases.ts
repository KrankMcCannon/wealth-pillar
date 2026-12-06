import { consistentFinancialRead, financialTransaction } from '@/server/repositories/db-executor';
import { historicalPurchaseRate } from '@/lib/currency/frankfurter';
import { financialDateKey } from '@/lib/utils/financial-date';
import { portfolioMarketSymbols } from './currency-conversion';
import { InvestmentRepository } from '@/server/repositories/investment.repository';
import { PortfolioSnapshotRepository } from '@/server/repositories/portfolio-snapshot.repository';
import { investments } from '@/server/db/schema';
import { getBatchMarketDataUseCase } from '../market-data/market-data.use-cases';
import {
  batchResultsToSeriesIndex,
  buildPortfolioHistoryWithSnapshots,
  enrichPortfolioFromInvestments,
} from './investment.portfolio.logic';
import type { InvestmentInsert, InvestmentsOverviewResult } from './investment.types';

export type {
  EnrichedInvestment,
  PortfolioSummary,
  AssetAllocationSlice,
  PortfolioResult,
  InvestmentsOverviewResult,
  InvestmentInsert,
} from './investment.types';

export async function getInvestmentsOverviewUseCase(
  userIds: string | string[],
  { includeHistory = true }: { includeHistory?: boolean } = {}
): Promise<InvestmentsOverviewResult> {
  const ids = Array.isArray(userIds) ? userIds : [userIds];
  const now = new Date();
  const day = financialDateKey(now);
  const { rows, snapshots } = await consistentFinancialRead(async (tx) => {
    const rows =
      ids.length === 1 && ids[0]
        ? await InvestmentRepository.findByUser(ids[0], tx)
        : await InvestmentRepository.findByUsers(ids, tx);
    const snapshots =
      includeHistory && rows.length ? await PortfolioSnapshotRepository.findByUserIds(ids, tx) : [];
    return { rows, snapshots };
  });

  if (rows.length === 0) {
    return {
      investments: [],
      summary: {
        totalInvested: 0,
        totalTaxPaid: 0,
        totalPaid: 0,
        totalCurrentValue: 0,
        totalInitialValue: 0,
        totalReturn: 0,
        totalReturnPercent: 0,
      },
      investedAllocation: [],
      marketValueAllocation: [],
      portfolioHistory: [],
      marketDataUpdatedAt: null,
    };
  }

  const symbols = portfolioMarketSymbols(rows);
  const batch = await getBatchMarketDataUseCase(symbols);
  const seriesIndex = batchResultsToSeriesIndex(batch);
  const freshnessTimes = batch
    .map((item) => item.lastUpdated)
    .filter((value): value is string => Boolean(value))
    .map((value) => new Date(value).getTime())
    .filter(Number.isFinite);

  const marketDataUpdatedAt =
    freshnessTimes.length === symbols.length
      ? new Date(Math.min(...freshnessTimes)).toISOString()
      : null;

  const portfolio = enrichPortfolioFromInvestments(rows, seriesIndex, day);
  const portfolioHistory = includeHistory
    ? buildPortfolioHistoryWithSnapshots(ids, rows, seriesIndex, snapshots, day)
    : [];

  return {
    ...portfolio,
    portfolioHistory,
    marketDataUpdatedAt,
  };
}

type InvestmentWrite = typeof investments.$inferInsert;

export async function prepareInvestmentCreation(data: InvestmentInsert): Promise<InvestmentWrite> {
  const createdAt = data.created_at ?? new Date();
  return {
    ...data,
    amount: data.amount?.toString(),
    shares_acquired: data.shares_acquired?.toString(),
    currency_rate: (
      await historicalPurchaseRate(data.currency ?? 'EUR', financialDateKey(createdAt))
    ).toString(),
    tax_paid: data.tax_paid?.toString(),
    net_earn: data.net_earn?.toString(),
    created_at: new Date(createdAt),
  } as InvestmentWrite;
}

export async function commitInvestmentCreation(data: InvestmentWrite) {
  return financialTransaction((tx) => InvestmentRepository.create(data, tx));
}

export async function addInvestmentUseCase(data: InvestmentInsert) {
  return commitInvestmentCreation(await prepareInvestmentCreation(data));
}

export async function deleteInvestmentUseCase(id: string, userId: string) {
  return financialTransaction((tx) => InvestmentRepository.delete(id, userId, tx));
}

export async function prepareInvestmentUpdate(
  id: string,
  userId: string,
  data: Partial<InvestmentInsert>,
  version?: string | null
) {
  const existing = await InvestmentRepository.findByIdAndUser(id, userId);
  if (!existing) throw new Error('NOT_FOUND');
  const expectedVersion = existing.updated_at?.toISOString() ?? null;
  if (version !== undefined && version !== expectedVersion)
    throw new Error('INVESTMENT_VERSION_CONFLICT');

  const now = new Date();
  const currency = data.currency ?? existing.currency;
  const day = financialDateKey(data.created_at ?? existing.created_at ?? now);
  const needsRate =
    currency !== existing.currency || day !== financialDateKey(existing.created_at ?? now);
  const updateData = {
    ...data,
    amount: data.amount?.toString(),
    shares_acquired: data.shares_acquired?.toString(),
    currency_rate: needsRate ? (await historicalPurchaseRate(currency, day)).toString() : undefined,
    tax_paid: data.tax_paid?.toString(),
    net_earn: data.net_earn?.toString(),
    created_at: data.created_at ? new Date(data.created_at) : undefined,
  } as Partial<InvestmentWrite>;
  return { id, userId, updateData, expectedVersion };
}

export async function commitInvestmentUpdate(
  prepared: Awaited<ReturnType<typeof prepareInvestmentUpdate>>
) {
  return financialTransaction((tx) =>
    InvestmentRepository.update(
      prepared.id,
      prepared.updateData,
      prepared.userId,
      tx,
      prepared.expectedVersion
    )
  );
}

export async function updateInvestmentUseCase(
  id: string,
  userId: string,
  data: Partial<InvestmentInsert>
) {
  return commitInvestmentUpdate(await prepareInvestmentUpdate(id, userId, data));
}

export async function getInvestmentByIdForUserUseCase(id: string, userId: string) {
  return await InvestmentRepository.findByIdAndUser(id, userId);
}

export function resolveInvestmentsTargetUserIds(
  currentUser: { id: string; role: string | null },
  groupUserIds: string[],
  selectedUser: string
): string[] {
  const isAdmin = currentUser.role === 'admin' || currentUser.role === 'superadmin';
  if (!isAdmin) return [currentUser.id];

  if (selectedUser !== 'all' && groupUserIds.includes(selectedUser)) {
    return [selectedUser];
  }

  return groupUserIds.length > 0 ? groupUserIds : [currentUser.id];
}
