import { MarketDataRepository } from '@/server/repositories/market-data.repository';

/** Seed quotes through the same lease-fenced writer used by production. */
export async function writeTestQuotes(
  symbol: string,
  values: Parameters<typeof MarketDataRepository.completeRefresh>[2]
) {
  const token = await MarketDataRepository.tryClaimRefresh(symbol, 0);
  if (!token) throw new Error('Unable to claim test refresh');
  return MarketDataRepository.completeRefresh(symbol, token, values);
}
