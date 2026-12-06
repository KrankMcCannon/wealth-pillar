import {
  fetchMarketJson,
  MarketHttpError,
  type MarketRequestPolicy,
} from '@/lib/market-provider-request';

/**
 * Twelve Data API Client
 * Wraps calls to the Twelve Data API for stock market data.
 */

const API_KEY = process.env.TWELVE_DATA_API_KEY;
const BASE_URL = 'https://api.twelvedata.com';
const REQUEST_TIMEOUT_MS = 4000;

function decodeTwelveData(body: unknown) {
  if (!body || typeof body !== 'object') throw new MarketHttpError(422);
  const result = body as { code?: number; status?: string };
  if (result.code || result.status === 'error')
    throw new MarketHttpError(Number(result.code) || 422);
  return body;
}

async function request(
  path: string,
  params: Record<string, string>,
  revalidate: number,
  policy: MarketRequestPolicy = {}
) {
  const query = new URLSearchParams({ ...params, apikey: API_KEY ?? '' });
  return fetchMarketJson(
    `${BASE_URL}/${path}?${query}`,
    revalidate,
    { timeoutMs: REQUEST_TIMEOUT_MS, ...policy },
    decodeTwelveData
  );
}

export interface StockQuote {
  symbol: string;
  name: string;
  exchange: string;
  mic_code: string;
  currency: string;
  datetime: string;
  timestamp: number;
  open: string;
  high: string;
  low: string;
  close: string; // Current price usually
  volume: string;
  previous_close: string;
  change: string;
  percent_change: string;
  average_volume: string;
  is_market_open: boolean;
}

export interface TimeSeriesData {
  time: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export const twelveData = {
  async getQuote(symbol: string, policy?: MarketRequestPolicy): Promise<StockQuote | null> {
    if (!API_KEY && policy) throw new MarketHttpError(401);
    if (!API_KEY) return null;
    try {
      return (await request('quote', { symbol }, 60, policy)) as StockQuote;
    } catch (error) {
      if (policy) throw error;
      return null;
    }
  },
  async getQuotes(symbols: string[]): Promise<Record<string, StockQuote>> {
    if (!API_KEY || symbols.length === 0) return {};
    const unique = [...new Set(symbols)];
    try {
      const data = await request('quote', { symbol: unique.join(',') }, 60);
      return unique.length === 1
        ? { [unique[0]!]: data as StockQuote }
        : (data as Record<string, StockQuote>);
    } catch {
      return {};
    }
  },
  async getTimeSeries(
    symbol: string,
    interval = '1day',
    outputsize = 30,
    policy?: MarketRequestPolicy
  ): Promise<TimeSeriesData[]> {
    if (!API_KEY && policy) throw new MarketHttpError(401);
    if (!API_KEY) return [];
    try {
      const data = (await request(
        'time_series',
        { symbol, interval, outputsize: String(outputsize) },
        3600,
        policy
      )) as { values?: TimeSeriesData[] };
      return Array.isArray(data.values) ? data.values : [];
    } catch (error) {
      // The refresh use case decides whether a fallback is appropriate.
      if (policy) throw error;
      return [];
    }
  },
};
