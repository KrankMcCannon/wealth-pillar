import { db } from '../src/server/db/drizzle';
import { investments, availableShares, marketDataCache } from '../src/server/db/schema';
import { refreshMarketSymbol } from '../src/server/use-cases/market-data/market-data.use-cases';
import { and, notInArray, sql } from 'drizzle-orm';
import { createMarketRequestThrottle } from '../src/lib/market-provider-request';
import { portfolioMarketSymbols } from '../src/server/use-cases/investments/currency-conversion';

const DEFAULT_INTERVAL = '1day';
const DEFAULT_OUTPUTSIZE = 365 * 2;

const parseArgs = () => {
  const args = process.argv.slice(2);
  const options = {
    symbols: [] as string[],
    from: 'investments',
    limit: 0,
    interval: DEFAULT_INTERVAL,
    outputsize: DEFAULT_OUTPUTSIZE,
    dryRun: false,
  };

  args.forEach((arg) => {
    if (arg.startsWith('--symbols=')) {
      const raw = arg.split('=')[1] || '';
      options.symbols = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith('--from=')) {
      options.from = arg.split('=')[1] || options.from;
    } else if (arg.startsWith('--limit=')) {
      options.limit = Number(arg.split('=')[1]) || 0;
    } else if (arg.startsWith('--interval=')) {
      options.interval = arg.split('=')[1] || options.interval;
    } else if (arg.startsWith('--outputsize=')) {
      options.outputsize = Number(arg.split('=')[1]) || options.outputsize;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    }
  });

  return options;
};

const fetchSymbols = async (from: string, limit: number) => {
  const table = from === 'available_shares' ? availableShares : investments;
  const query = db.selectDistinct({ symbol: table.symbol }).from(table);
  const data = limit > 0 ? await query.limit(limit) : await query;
  const symbols = (data || []).map((row) => row.symbol).filter(Boolean);
  const currencies =
    from === 'available_shares'
      ? []
      : await db.selectDistinct({ currency: investments.currency }).from(investments);
  return portfolioMarketSymbols([
    ...symbols.map((symbol) => ({ symbol: String(symbol), currency: 'EUR' })),
    ...currencies.map(({ currency }) => ({ symbol: '', currency })),
  ]).filter(Boolean);
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const main = async () => {
  const options = parseArgs();
  const symbols =
    options.symbols.length > 0
      ? Array.from(new Set(options.symbols.map((s) => s.toUpperCase())))
      : await fetchSymbols(options.from, options.limit);

  for (const pair of ['EUR/USD', 'EUR/GBP', 'EUR/CHF'])
    if (!symbols.includes(pair)) symbols.push(pair);

  // Benchmarks and other catalog symbols may be viewed without being held.
  // Refresh a bounded oldest-first batch after the held assets and FX pairs.
  if (!options.symbols.length && options.from === 'investments') {
    const cached = await db
      .select({ symbol: marketDataCache.symbol })
      .from(marketDataCache)
      .where(
        and(
          sql`case when jsonb_typeof(${marketDataCache.data}) = 'array'
          then jsonb_array_length(${marketDataCache.data}) > 0 else false end`,
          notInArray(marketDataCache.symbol, symbols),
          sql`${marketDataCache.refresh_lease_until} is null or ${marketDataCache.refresh_lease_until} <= clock_timestamp()`
        )
      )
      .orderBy(sql`${marketDataCache.last_checked_at} asc nulls first, ${marketDataCache.symbol}`)
      .limit(20);
    symbols.push(...cached.map((row) => row.symbol));
  }

  if (symbols.length === 0) {
    process.stdout.write('No symbols found to update.\n');
    return;
  }

  process.stdout.write(`Updating ${symbols.length} symbols from ${options.from}...\n`);

  let failureCount = 0;
  let processed = 0;
  const signal = AbortSignal.timeout(24 * 60_000);
  // Basic includes 8 credits per minute. This spaces this job's own attempts;
  // on-demand callers using the same API key have a separate request policy.
  const beforeTwelveDataRequest = createMarketRequestThrottle(8_000);
  for (const symbol of symbols) {
    if (signal.aborted) break;
    const result = await refreshMarketSymbol(symbol, 'scheduled', {
      interval: options.interval,
      outputsize: options.outputsize,
      dryRun: options.dryRun,
      signal,
      beforeTwelveDataRequest,
    });
    processed++;
    if (result.outcome === 'failed') {
      failureCount++;
      process.stderr.write(`[ERR] ${symbol}: no usable provider result\n`);
    } else {
      process.stdout.write(
        `[${options.dryRun ? 'DRY' : result.outcome}] ${symbol}: ${result.data.length} rows\n`
      );
    }
    await sleep(250); // Applies after failures too.
  }
  if (failureCount || processed < symbols.length) process.exitCode = 1;
};

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : 'Market refresh failed');
    process.exitCode = 1;
  })
  .finally(() => db.$client.end());
