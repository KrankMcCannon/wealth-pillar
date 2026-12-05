import { config } from 'dotenv';
import { createPostgresClient } from '../../src/server/db/postgres-client';
import { parseBudgetRepair, repairBudgetHistory } from './budget-history-repair';
import { migrateDatabase } from './migrations.mjs';
import { ReleaseError, requireMigrationEndpoint } from './release-target';

let phase: 'preflight' | 'apply' | 'verify' = 'preflight';

async function main() {
  const args = process.argv.slice(2);
  if (
    args.some((arg) => !['--production', '--local', '--apply'].includes(arg)) ||
    new Set(args).size !== args.length ||
    Number(args.includes('--production')) + Number(args.includes('--local')) !== 1
  ) {
    throw new ReleaseError(
      'Usage: pnpm db:release --local|--production [--apply]. Without --apply, read-only.'
    );
  }
  const production = args.includes('--production');
  const apply = args.includes('--apply');
  if (process.env.CI !== 'true') config({ path: '.env.migrate.local', quiet: true });
  const url = requireMigrationEndpoint(
    process.env.DATABASE_MIGRATION_URL,
    production ? 'production' : 'local'
  );
  const db = createPostgresClient(
    url,
    {
      max: 1,
      onnotice: () => {},
    },
    false
  );
  try {
    const verify = async () =>
      db.begin(async (tx) => {
        await tx`set transaction read only`;
        return migrateDatabase(tx, 'verify');
      });
    if (!apply) {
      process.stdout.write(JSON.stringify({ mode: 'status', ...(await verify()) }) + '\n');
      return;
    }
    phase = 'apply';
    await db.begin(async (tx) => {
      await tx`set local TimeZone = 'UTC'`;
      await tx`set local idle_in_transaction_session_timeout = '15s'`;
      await tx`set local transaction_timeout = '5min'`;
      const [role] = await tx`select current_user as name`;
      if (role?.name !== 'postgres')
        throw new ReleaseError('Database login is not the expected DDL role.');
      return migrateDatabase(tx, 'migrate', Number.MAX_SAFE_INTEGER, async (file) => {
        if (file.name !== '0004_budget_category_exclusivity') return;
        const scope = parseBudgetRepair(process.env.WP_BUDGET_HISTORY_REPAIR);
        if (scope) return repairBudgetHistory(tx, scope);
      });
    });
    phase = 'verify';
    const report = await verify();
    if (report.pending !== 0) throw new ReleaseError('Pending migrations remain after commit.');
    process.stdout.write(JSON.stringify({ mode: 'applied', ...report }) + '\n');
  } finally {
    await db.end({ timeout: 5 });
  }
}

function diagnosis(error: unknown) {
  if (error instanceof ReleaseError) return error.message;
  if (error instanceof Error && error.message.startsWith('Database catalog diverges:')) {
    return 'Database schema differs from the verified catalog. Investigate drift before retrying.';
  }
  if (
    error instanceof Error &&
    /^(Unknown (or modified migration history|historical migration)|Unadopted database:|Database history is not adopted|PostgreSQL 17 or newer)/.test(
      error.message
    )
  )
    return error.message;
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  switch (code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
    case 'ENETUNREACH':
    case 'ETIMEDOUT':
    case 'CONNECT_TIMEOUT':
      return 'Database connection unavailable. For IPv4 use the Supabase Session pooler URI on port 5432.';
    case '28P01':
    case '28000':
      return 'Database authentication failed. Check the stored Session pooler username and database password.';
    case '55P03':
    case '57014':
    case '40001':
    case '40P01':
      return 'PostgreSQL could not complete within the lock or execution limits. Check status and retry in a quiet window.';
    case '23505':
      return 'An exclusivity preflight or a unique constraint failed. Check the approved data mapping; never select a budget automatically.';
    default:
      return typeof code === 'string' && /^[A-Z0-9_]{2,40}$/.test(code)
        ? `PostgreSQL or connection failure (${code}).`
        : 'Migration failed. Check the catalog, journal and migration prerequisites.';
  }
}
main().catch((error: unknown) => {
  const recovery =
    phase === 'apply' || phase === 'verify'
      ? ' Release not confirmed; run the read-only status command before retrying. Do not deploy yet.'
      : '';
  process.stderr.write(diagnosis(error) + recovery + '\n');
  process.exitCode = 1;
});
