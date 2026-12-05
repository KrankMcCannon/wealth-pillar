#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { availableParallelism, platform, release, arch, totalmem } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { register } from 'tsx/esm/api';
import { register as registerCjs } from 'tsx/cjs/api';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrateDatabase } from '../db/migrations.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const print = (line) => process.stdout.write(line + '\n');
const { values } = parseArgs({
  options: {
    'reports-only': { type: 'boolean' },
    rows: { type: 'string', default: '10000,100000,1000000' },
    samples: { type: 'string', default: '20' },
    concurrency: { type: 'string', default: '1,8' },
    output: { type: 'string' },
    'pg-bin': { type: 'string' },
    help: { type: 'boolean' },
  },
});
if (values.help) {
  print(
    'Usage: node scripts/baseline/run.mjs --output <new.json> [--rows 10000,100000,1000000] [--samples 20] [--concurrency 1,8] [--pg-bin /path/to/bin] [--reports-only]'
  );
  process.exit(0);
}
function numberList(value, allowed, label) {
  const numbers = value.split(',').map((x) => (/^\d+$/.test(x) ? Number(x) : NaN));
  if (new Set(numbers).size !== numbers.length || numbers.some((x) => !allowed(x))) {
    throw new Error('Invalid ' + label);
  }
  return numbers.sort((a, b) => a - b);
}
const sizes = numberList(values.rows, (x) => [10_000, 100_000, 1_000_000].includes(x), 'row sizes');
const levels = numberList(values.concurrency, (x) => x >= 1 && x <= 16, 'concurrency');
const samples = numberList(values.samples, (x) => x >= 20 && x <= 500, 'sample count');
if (samples.length !== 1) throw new Error('Provide exactly one sample count (20–500)');
if (!values.output) throw new Error('--output must identify a new report file');
const output = resolve(values.output);
if (existsSync(output)) throw new Error('Output already exists; choose a fresh report filename');

function tool(binary, args) {
  const bin = values['pg-bin'] ? resolve(values['pg-bin'], binary) : binary;
  return execFileSync(bin, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, LC_ALL: 'C', TZ: 'UTC' },
  }).trim();
}
if (!/\b17\./.test(tool('pg_ctl', ['--version']))) throw new Error('PostgreSQL 17 tools required');

const work = mkdtempSync('/tmp/wp-r0-');
const dbPath = join(work, 'data');
const socket = join(work, '.s.PGSQL.5432');
const database = 'wealth_pillar_test'; // Hard-coded; never read from CLI/environment.
let started = false;
let admin;
let app;
function client(user, max) {
  return postgres({
    path: socket,
    host: work,
    port: 5432,
    user,
    database,
    max,
    prepare: false,
    ssl: false,
    infer: false,
    connect_timeout: 5,
    queue_timeout: 8,
    onnotice: () => {},
    connection: {
      TimeZone: 'UTC',
      statement_timeout: user === 'pool_user' ? 30_000 : 0,
    },
  });
}
function stop() {
  if (started || existsSync(join(dbPath, 'postmaster.pid'))) {
    tool('pg_ctl', ['-D', dbPath, '-m', 'fast', '-w', 'stop']);
  }
  rmSync(work, { recursive: true, force: true });
}
function pgVersion(raw) {
  const version = Number(raw);
  if (!Number.isInteger(version) || Math.floor(version / 10000) !== 17) {
    throw new Error('Expected PostgreSQL 17 server');
  }
  return version;
}
function syntheticUuid(key) {
  const hex = createHash('md5').update(key).digest('hex');
  return [0, 8, 12, 16, 20].map((x, i) => hex.slice(x, [8, 12, 16, 20, 32][i])).join('-');
}
function percentile(sorted, p) {
  return Math.round(sorted[Math.ceil(sorted.length * p) - 1] * 1000) / 1000;
}
async function timed(workload, concurrency, count, client) {
  const firstStart = performance.now();
  const response = await workload();
  const firstObservedMs = performance.now() - firstStart;
  const times = [];
  let next = 0;
  let maxConnections = 0;
  let maxWaiting = 0;
  function observe() {
    maxConnections = Math.max(maxConnections, client.stats.connections);
    maxWaiting = Math.max(maxWaiting, client.stats.waiting);
  }
  const timer = setInterval(observe, 1);
  try {
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (next++ < count) {
          const start = performance.now();
          const query = workload();
          observe();
          await query;
          times.push(performance.now() - start);
          observe();
        }
      })
    );
  } finally {
    clearInterval(timer);
  }
  times.sort((a, b) => a - b);
  return {
    samples: times.length,
    concurrency,
    firstObservedMs: +firstObservedMs.toFixed(3),
    p50Ms: percentile(times, 0.5),
    p95Ms: percentile(times, 0.95),
    p99Ms: percentile(times, 0.99),
    maxMs: percentile(times, 1),
    rowsReturned: Array.isArray(response)
      ? response.length
      : (response?.data?.length ?? Number(response != null)),
    mappedJsonBytes: Buffer.byteLength(JSON.stringify(response)),
    sampledPool: { maxConnections, maxWaiting },
  };
}

let interrupt;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (interrupt) return;
    interrupt = signal;
    await Promise.allSettled([admin?.end({ timeout: 1 }), app?.end({ timeout: 1 })]);
  });
}

try {
  tool('initdb', [
    '-D',
    dbPath,
    '-U',
    'postgres',
    '--auth-local=trust',
    '--auth-host=reject',
    '--locale=C',
    '--encoding=UTF8',
  ]);
  appendFileSync(
    join(dbPath, 'postgresql.conf'),
    [
      '',
      "listen_addresses = ''",
      "unix_socket_directories = '" + work + "'",
      'unix_socket_permissions = 0700',
      "timezone = 'UTC'",
      "log_statement = 'none'",
      '',
    ].join('\n')
  );
  tool('pg_ctl', ['-D', dbPath, '-l', join(work, 'server.log'), '-w', 'start']);
  started = true;
  tool('createdb', ['-h', work, '-p', '5432', '-U', 'postgres', database]);
  // Explicitly sanitize server imports (which construct a lazy default client).
  for (const key of Object.keys(process.env)) if (/^PG/.test(key)) delete process.env[key];
  Object.assign(process.env, {
    PGHOST: work,
    PGPORT: '5432',
    PGDATABASE: database,
    PGUSER: 'pool_user',
    NODE_ENV: 'test',
    DB_TELEMETRY_ENABLED: 'false',
    DB_RELATIONAL_READS: 'true',
  });
  for (const key of [
    'DATABASE_URL',
    'DATABASE_ADMIN_URL',
    'DATABASE_MIGRATION_URL',
    'WP_RUNTIME_DB_TARGET_SHA256',
  ])
    delete process.env[key];
  process.chdir(root);
  registerCjs({ tsconfig: join(root, 'tsconfig.json') });
  register({ tsconfig: join(root, 'tsconfig.json') });
  const [
    { TransactionsRepository },
    { AccountsRepository },
    { BudgetPeriodsRepository },
    { ReportContributionsRepository },
  ] = await Promise.all([
    import('../../src/server/repositories/transactions.repository.ts'),
    import('../../src/server/repositories/accounts.repository.ts'),
    import('../../src/server/repositories/budget-periods.repository.ts'),
    import('../../src/server/repositories/report-contributions.repository.ts'),
  ]);
  admin = client('postgres', 1);
  const [instance] = await admin.unsafe(
    "select current_database() as database, inet_server_addr()::text as address, current_setting('data_directory') as directory, current_setting('server_version_num') as version"
  );
  if (
    instance.database !== database ||
    instance.address !== null ||
    instance.directory.replace(/^\/private\/tmp\//, '/tmp/') !== dbPath
  ) {
    throw new Error('Refusing to benchmark anything except this freshly created local instance');
  }
  const serverVersion = pgVersion(instance.version);
  const journal = await admin.begin(async (tx) => {
    await tx.unsafe(readFileSync('tests/integration/platform-prerequisites.sql', 'utf8'));
    return migrateDatabase(tx);
  });
  if (journal.pending !== 0) throw new Error('Fixture catalog has pending migrations');
  await admin.unsafe('alter role pool_user login');
  await admin.unsafe(readFileSync(new URL('./fixture.sql', import.meta.url), 'utf8'));
  app = client('pool_user', 3);
  const [role] = await app.unsafe(
    'select current_user as name, inet_server_addr()::text as address'
  );
  if (role.name !== 'pool_user' || role.address !== null)
    throw new Error('Unexpected benchmark role or endpoint');
  const db = drizzle(app);
  const group = syntheticUuid('group:0');
  const member = syntheticUuid('user:0:0');
  const account = syntheticUuid('account:0:0');
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    artifactScope:
      'SQL + production repository mapping, synthetic local PostgreSQL 17 over private Unix socket',
    host: {
      platform: platform(),
      release: release(),
      arch: arch(),
      logicalCpus: availableParallelism(),
      memoryBytes: totalmem(),
      node: process.version,
    },
    database: {
      serverVersion,
      journal,
      role: 'pool_user',
      maxClientConnections: 3,
      preparedStatements: false,
      statisticsTarget: 100,
    },
    fixture: {
      seed: 'wp-r0-v1',
      lastFinancialDay: '2026-11-18',
      groupCount: 16,
      usersPerGroup: 8,
      accountsPerGroup: 17,
    },
    limitations: [
      'First observed is not a cold-cache measurement.',
      'JSON bytes are mapped result sizes, not wire or browser payload sizes.',
      'This process does not measure HTTP, Core Web Vitals, or hosted page latency.',
      'Pool peaks are sampled, not an exhaustive driver trace.',
      'Only the documented repository projections are measured.',
    ],
    cohorts: [],
  };
  let loaded = 0;
  const seed = readFileSync(new URL('./transactions.sql', import.meta.url), 'utf8');
  for (const rows of sizes) {
    if (interrupt) throw new Error('Benchmark interrupted');
    const seedStart = performance.now();
    await admin.begin(async (tx) => {
      // Only user triggers are skipped for loading; constraints/FKs stay active.
      // Triggers are restored atomically and never disabled during measurements.
      await tx.unsafe('alter table transactions disable trigger user');
      await tx.unsafe(seed, [loaded + 1, rows]);
      await tx.unsafe('alter table transactions enable trigger user');
    });
    loaded = rows;
    await admin.unsafe('analyze');
    const seedAndAnalyzeMs = Math.round(performance.now() - seedStart);
    const [distribution] = await admin.unsafe(
      [
        'select count(*)::int as total,',
        'count(*) filter(where group_id=$1)::int as household,',
        'count(*) filter(where group_id=$1 and user_id=$2)::int as member,',
        "count(*) filter(where group_id=$1 and date between '2026-10-01' and '2026-11-18')::int as household_report_month_window,",
        "count(*) filter(where group_id=$1 and date between '2024-11-19' and '2026-11-18')::int as household_report_year_window,",
        'count(distinct group_id)::int as groups,',
        "count(*) filter(where type='transfer')::int as transfers from transactions",
      ].join(' '),
      [group, member]
    );
    if (
      distribution.total !== rows ||
      distribution.groups !== 16 ||
      distribution.household <= rows / 2 ||
      !distribution.member ||
      !distribution.transfers
    ) {
      throw new Error('Synthetic cohort consistency check failed');
    }
    const [startingCursor] = await admin.unsafe(
      'select date::text, created_at::text, id from transactions where group_id=$1 and user_id=$2 order by date desc, created_at desc nulls last,id desc offset $3 limit 1',
      [group, member, Math.floor(distribution.member / 2)]
    );
    const cursorAfter = {
      date: startingCursor.date,
      createdAt: startingCursor.created_at,
      id: startingCursor.id,
    };
    const recent = {
      startDate: new Date('2026-10-01T12:00:00Z'),
      endDate: new Date('2026-11-18T12:00:00Z'),
    };
    const annual = { startDate: new Date('2024-11-19T12:00:00Z'), endDate: recent.endDate };
    const monthlyWindows = [
      { start: '2026-11-01', end: '2026-11-18' },
      { start: '2026-10-01', end: '2026-10-18' },
    ];
    const annualWindows = [
      { start: '2025-11-19', end: '2026-11-18' },
      { start: '2024-11-19', end: '2025-11-18' },
    ];
    const memberScope = {
      memberId: member,
      exclusiveAccountIds: [account, syntheticUuid('account:0:8')],
    };
    const workload = {
      ledger_household_first: (x) => TransactionsRepository.getByGroup(group, { limit: 30 }, x),
      ledger_member_first: (x) =>
        TransactionsRepository.getByGroup(group, { userId: member, limit: 30 }, x),
      ledger_member_deep: (x) =>
        TransactionsRepository.getByGroup(group, { userId: member, cursorAfter, limit: 30 }, x),
      ledger_account_first: (x) =>
        TransactionsRepository.getByGroup(group, { accountId: account, limit: 30 }, x),
      ledger_reserve_member_first: (x) =>
        TransactionsRepository.getByGroup(group, { reserveViewerId: member, limit: 30 }, x),
      report_month_union_aggregate: (x) =>
        TransactionsRepository.aggregateByGroup(group, recent, x),
      report_year_union_aggregate: (x) => TransactionsRepository.aggregateByGroup(group, annual, x),
      r1_month_daily_union: (x) =>
        ReportContributionsRepository.overviewQuery(
          { groupId: group, start: '2026-10-01', end: '2026-11-18' },
          x
        ),
      r1_year_daily_union: (x) =>
        ReportContributionsRepository.overviewQuery(
          { groupId: group, start: '2024-11-19', end: '2026-11-18' },
          x
        ),
      r3_month_group: (x) =>
        ReportContributionsRepository.overviewWindowsQuery(group, monthlyWindows, undefined, x),
      r3_month_member: (x) =>
        ReportContributionsRepository.overviewWindowsQuery(group, monthlyWindows, memberScope, x),
      r3_year_group: (x) =>
        ReportContributionsRepository.overviewWindowsQuery(group, annualWindows, undefined, x),
      r3_year_member: (x) =>
        ReportContributionsRepository.overviewWindowsQuery(group, annualWindows, memberScope, x),
      home_accounts_by_group: (x) => AccountsRepository.findByGroup(group, x),
      budget_active_member: (x) => BudgetPeriodsRepository.findActiveByUser(member, x),
      budget_history_member: (x) => BudgetPeriodsRepository.findByUser(member, x),
    };
    const results = [];
    for (const [name, run] of Object.entries(workload)) {
      if (interrupt) throw new Error('Benchmark interrupted');
      if (values['reports-only'] && !/^(?:r1_|r3_)/.test(name)) continue;
      const queries = [];
      const recordingDb = drizzle(app, {
        logger: { logQuery: (query, params) => queries.push({ query, params }) },
      });
      const recorded = await run(recordingDb);
      if (queries.length !== 1 || !/^\(*select\s+/i.test(queries[0].query)) {
        throw new Error('Expected one read-only repository statement: ' + name);
      }
      if (name.startsWith('ledger_') && recorded.data.length !== 30) {
        throw new Error('Missing fixture rows for ' + name);
      }
      const [{ query, params }] = queries;
      const measurements = [];
      for (const concurrency of levels) {
        measurements.push(await timed(() => run(db), concurrency, samples[0], app));
      }
      const [explain] = await app.unsafe(
        'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + query,
        params
      );
      const plan = explain['QUERY PLAN'];
      results.push({
        name,
        statementsPerCall: queries.length,
        sqlFingerprint: createHash('sha256').update(query).digest('hex'),
        measurements,
        plan,
      });
    }
    report.cohorts.push({ rows, seedAndAnalyzeMs, distribution, results });
    print(
      'Completed ' +
        rows +
        ': household ' +
        distribution.household +
        ', member ' +
        distribution.member +
        '; ' +
        results.length +
        ' repository query shapes'
    );
  }
  if (interrupt) throw new Error('Benchmark interrupted');
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  print('Report: ' + output);
} finally {
  await Promise.allSettled([admin?.end({ timeout: 2 }), app?.end({ timeout: 2 })]);
  stop();
}
