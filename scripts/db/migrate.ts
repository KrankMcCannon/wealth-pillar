import { config } from 'dotenv';
import { createPostgresClient } from '../../src/server/db/postgres-client';
import { migrateDatabase } from './migrations.mjs';
import { validateDatabaseUrl } from '../../src/server/db/connection-config';

async function main() {
  config({ path: '.env', quiet: true });
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error('DATABASE_ADMIN_URL is required');
  validateDatabaseUrl(url, 'DATABASE_ADMIN_URL', true);
  // Administrative work has its own bounded statement/lock limits. The shorter
  // runtime transaction deadline must not terminate a schema backfill mid-flight.
  const client = createPostgresClient(url, {
    max: 1,
    connection: { statement_timeout: 60_000, transaction_timeout: 0 },
  });
  try {
    const mode = process.argv[2] ?? 'migrate';
    const strict = process.argv.includes('--require-current');
    if (strict && mode !== 'verify') throw new Error('--require-current requires verify mode');
    const result = await client.begin(async (tx) => {
      if (mode === 'verify') await tx`set transaction read only`;
      return migrateDatabase(tx, mode);
    });
    if (strict && result.pending !== 0) {
      process.stderr.write(`Release blocked: ${result.pending} pending migration(s).\n`);
      process.exitCode = 1;
    }
    process.stdout.write(JSON.stringify(result) + '\n');
  } finally {
    await client.end({ timeout: 5 });
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(
    (error instanceof Error ? error.message : 'Database migration failed') + '\n'
  );
  process.exitCode = 1;
});
