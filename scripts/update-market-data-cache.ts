import { appendFile, type FileHandle } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { db } from '../src/server/db/drizzle';
import { investments, availableShares } from '../src/server/db/schema';
import { refreshMarketSymbol } from '../src/server/use-cases/market-data/market-data.use-cases';
import { MarketDataRepository } from '../src/server/repositories/market-data.repository';
import { withPrivateMarketReport } from '../src/server/use-cases/market-data/private-report';
import { createMarketRequestThrottle } from '../src/lib/market-provider-request';
import { historicalOnlyCatalogSymbols } from '../src/server/use-cases/market-data/listing-lifecycle';
import {
  marketProviderFor,
  planMarketCatalogExclusions,
  runScheduledMarketRefresh,
  type MarketRefreshDiagnostic,
} from '../src/server/use-cases/market-data/scheduled-refresh-policy';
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
    fxFullHistory: false,
    privateReport: '',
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
    } else if (arg.startsWith('--private-report=')) {
      options.privateReport = arg.slice('--private-report='.length);
      if (!isAbsolute(options.privateReport)) throw new Error('Invalid diagnostic path');
    } else if (arg === '--fx-full-history') {
      options.fxFullHistory = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else {
      throw new Error('Invalid market refresh argument');
    }
  });

  if (
    options.fxFullHistory &&
    (!options.symbols.length ||
      options.symbols.some((symbol) => marketProviderFor(symbol.toUpperCase()) !== 'frankfurter'))
  )
    throw new Error('FX history repair requires explicit currency pairs');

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

const refreshMarketCache = async (options: ReturnType<typeof parseArgs>, report?: FileHandle) => {
  const diagnostics: MarketRefreshDiagnostic[] = [];
  const symbols =
    options.symbols.length > 0
      ? Array.from(new Set(options.symbols.map((s) => s.toUpperCase())))
      : await fetchSymbols(options.from, options.limit);

  if (!options.fxFullHistory) {
    for (const pair of ['EUR/USD', 'EUR/GBP', 'EUR/CHF'])
      if (!symbols.includes(pair)) symbols.push(pair);
  }

  const required = new Set(symbols);

  // Benchmarks and other catalog symbols may be viewed without being held.
  // Refresh a bounded oldest-first batch after the held assets and FX pairs.
  if (!options.symbols.length && options.from === 'investments') {
    symbols.push(
      ...(await MarketDataRepository.listOptionalCatalogBatch(
        planMarketCatalogExclusions(required, historicalOnlyCatalogSymbols)
      ))
    );
    process.stdout.write(
      `Historical-only catalog policy configured for ${historicalOnlyCatalogSymbols.length} listing(s).\n`
    );
  }

  if (symbols.length === 0) {
    process.stdout.write('No symbols found to update.\n');
    return;
  }

  process.stdout.write(`Updating ${symbols.length} symbols from ${options.from}...\n`);

  const signal = AbortSignal.timeout(24 * 60_000);
  // Basic includes 8 credits per minute. This spaces this job's own attempts;
  // on-demand callers using the same API key have a separate request policy.
  const beforeTwelveDataRequest = createMarketRequestThrottle(8_000);
  const stats = await runScheduledMarketRefresh({
    symbols,
    required,
    signal,
    ...(report
      ? {
          onDiagnostic: (event: MarketRefreshDiagnostic) => {
            diagnostics.push(event);
          },
        }
      : {}),
    async refresh(symbol) {
      const result = await refreshMarketSymbol(symbol, 'scheduled', {
        interval: options.interval,
        outputsize: options.outputsize,
        dryRun: options.dryRun,
        fxFullHistory: options.fxFullHistory,
        optionalCatalog: !required.has(symbol),
        signal,
        beforeTwelveDataRequest,
      });
      // Give a canceled job the chance to record deferrals without waiting.
      if (!signal.aborted) await sleep(250);
      return result;
    },
  });
  const status =
    stats.failed || stats.deferred ? 'failed' : stats.catalogGaps ? 'degraded' : 'complete';
  process.stdout.write(
    `Market refresh summary: ${JSON.stringify({ dryRun: options.dryRun, status, ...stats })}\n`
  );
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_STEP_SUMMARY) {
    const details = Object.entries(stats.diagnosticsByReason).map(
      ([key, count]) => `- ${key}: ${count}`
    );
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      [
        `## Market refresh: ${status}`,
        '',
        `Refreshed: ${stats.refreshed} · Fresh cache: ${stats.cached} · Failed: ${stats.failed} · Deferred: ${stats.deferred} · Optional catalog gaps: ${stats.catalogGaps}`,
        '',
        ...details,
        '',
      ].join('\n')
    );
  }
  if (stats.catalogGaps) {
    const warning = `${stats.catalogGaps} optional catalog entries were unavailable from both endpoints; existing histories retained.`;
    process.stdout.write(
      `${process.env.GITHUB_ACTIONS === 'true' ? '::warning::' : ''}${warning}\n`
    );
  }
  if (report) {
    await report.writeFile(
      JSON.stringify({ createdAt: new Date().toISOString(), diagnostics }, null, 2)
    );
  }
  if (status === 'failed') process.exitCode = 1;
};

async function main() {
  const options = parseArgs();
  if (!options.privateReport) return refreshMarketCache(options);
  if (!options.dryRun || process.env.CI || process.env.GITHUB_ACTIONS)
    throw new Error('Private diagnostics require a local dry run');

  await withPrivateMarketReport(options.privateReport, (report) =>
    refreshMarketCache(options, report)
  );
  process.stdout.write('Private dry-run report created. Do not copy it to a public issue or CI.\n');
}

main()
  .catch(() => {
    console.error(
      'Market refresh failed before completion. Check the database and job configuration.'
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await db.$client.end();
    } catch {
      console.error('Market refresh could not close the database client cleanly.');
      process.exitCode = 1;
    }
  });
