import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { migrateDatabase } from '../scripts/db/migrations.mjs';

const url = new URL(process.env.E2E_DATABASE_ADMIN_URL ?? '');
const runtime = new URL(process.env.DATABASE_URL ?? '');
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
  url.pathname !== '/wealth_pillar_e2e' ||
  url.username !== 'postgres' ||
  runtime.username !== 'pool_user' ||
  !runtime.password ||
  runtime.host !== url.host ||
  runtime.pathname !== url.pathname ||
  !['postgres:', 'postgresql:'].includes(runtime.protocol) ||
  !['postgres:', 'postgresql:'].includes(url.protocol) ||
  runtime.search ||
  url.search
) {
  throw new Error('The E2E migrator requires the isolated loopback database');
}
const db = postgres(url.toString(), { max: 1, onnotice: () => {} });
try {
  await db.begin(async (tx) => {
    await tx.unsafe(readFileSync('tests/integration/platform-prerequisites.sql', 'utf8'));
    await migrateDatabase(tx);
    const [ddl] =
      await tx`select format('alter role pool_user login password %L', ${decodeURIComponent(runtime.password)}::text) as sql`;
    await tx.unsafe(ddl.sql);
  });
} finally {
  await db.end();
}
