import { randomUUID } from 'node:crypto';
import { deepStrictEqual } from 'node:assert';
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
const group = randomUUID();
const user = randomUUID();
const period = randomUUID();
const budget = randomUUID();
const category = 'ci_upgrade_food';
const quote = [{ datetime: '2026-10-30', close: '10' }];
const snapshot = [{ id: budget, categories: [category] }];
try {
  // Start at the currently supported pre-release checkpoint, not an empty
  // latest schema. Commit the synthetic history before applying the upgrade.
  await db.begin(async (tx) => {
    await tx.unsafe(readFileSync('tests/integration/platform-prerequisites.sql', 'utf8'));
    await migrateDatabase(tx, 'migrate', 3);
    await tx`insert into groups(id,name,user_ids) values(${group},'CI migration fixture',ARRAY[]::uuid[])`;
    await tx`insert into users(id,group_id,role,name,email,clerk_id)
      values(${user},${group},'admin','Synthetic','upgrade@example.test','ci-upgrade-actor')`;
    await tx`insert into categories(key,label,icon,color,group_id)
      values(${category},'Synthetic','Circle','#000000',${group})`;
    await tx`insert into budgets(id,description,amount,categories,user_id,group_id)
      values(${budget},'Archived fixture',10,${tx.json([category])},${user},${group})`;
    await tx`insert into budget_periods(id,user_id,group_id,start_date,end_date,is_active,budgets_snapshot)
      values(${period},${user},${group},'2026-10-01','2026-10-31',false,${tx.json(snapshot)})`;
    await tx`insert into market_data_cache(symbol,data,last_updated)
      values('CI_UPGRADE',${tx.json(quote)},'2026-10-30T00:00:00Z')`;
  });
  const result = await db.begin(async (tx) => {
    const upgraded = await migrateDatabase(tx);
    const [ddl] =
      await tx`select format('alter role pool_user login password %L', ${decodeURIComponent(runtime.password)}::text) as sql`;
    await tx.unsafe(ddl.sql);
    return upgraded;
  });
  const app = postgres(runtime.toString(), { max: 1 });
  try {
    await app.begin(async (tx) => {
      await tx`set transaction read only`;
      const [role] =
        await tx`select current_user as name, rolsuper from pg_roles where rolname=current_user`;
      deepStrictEqual(role, { name: 'pool_user', rolsuper: false });
      const [periodRow] = await tx`select budgets_snapshot from budget_periods where id=${period}`;
      const [assignment] =
        await tx`select budget_id, category_key from budget_period_categories where period_id=${period}`;
      const [owner] =
        await tx`select user_id from budget_categories where budget_id=${budget} and category_key=${category}`;
      const [cache] =
        await tx`select data, last_updated, last_checked_at, refresh_lease_until, refresh_lease_id
        from market_data_cache where symbol='CI_UPGRADE'`;
      deepStrictEqual(periodRow?.budgets_snapshot, snapshot);
      deepStrictEqual(assignment, { budget_id: budget, category_key: category });
      deepStrictEqual(owner?.user_id, user);
      deepStrictEqual(cache?.data, quote);
      deepStrictEqual(new Date(cache?.last_updated).toISOString(), '2026-10-30T00:00:00.000Z');
      deepStrictEqual(
        [cache?.last_checked_at, cache?.refresh_lease_until, cache?.refresh_lease_id],
        [null, null, null]
      );
    });
  } finally {
    await app.end();
  }
  process.stdout.write(
    `Verified synthetic upgrade from baseline 0003 to ${result.applied} applied migrations with pool_user.\n`
  );
} finally {
  await db.end();
}
