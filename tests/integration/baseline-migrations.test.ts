import { readFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import { createPostgresClient } from '@/server/db/postgres-client';
import { migrateDatabase } from '../../scripts/db/migrations.mjs';
import {
  assertCatalogEquivalent,
  expectedCatalog,
  readCatalog,
} from '../../scripts/db/catalog.mjs';

const client = createPostgresClient(process.env.DATABASE_URL!, { max: 1 });
const prerequisites = readFileSync('tests/integration/platform-prerequisites.sql', 'utf8');
const baseline = readFileSync('src/server/db/baseline/0000_verified_baseline.sql', 'utf8');
const indexes = JSON.parse(readFileSync('src/server/db/baseline/indexes.json', 'utf8')) as {
  name: string;
  sql: string;
}[];
const rollback = new Error('rollback test fixture');
afterAll(() => client.end());

it('builds the exact production-shaped catalog from an empty PostgreSQL 17 database', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      expect(await migrateDatabase(tx, 'migrate', 0)).toEqual({ applied: 1, pending: 0 });
      expect(await migrateDatabase(tx, 'verify', 0)).toEqual({ applied: 1, pending: 0 });
      assertCatalogEquivalent(expectedCatalog(), await readCatalog(tx));
      throw rollback;
    })
  ).rejects.toBe(rollback);
});

it('adopts an equivalent existing catalog without replaying any DDL', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      await tx.unsafe(baseline);
      await tx`create temp table baseline_oids as select oid from pg_class where relnamespace='public'::regnamespace`;
      expect(await migrateDatabase(tx, 'adopt', 0)).toEqual({ applied: 1, pending: 0 });
      const [result] =
        await tx`select count(*)::int as missing from baseline_oids old where not exists(select 1 from pg_class c where c.oid=old.oid)`;
      expect(result?.missing).toBe(0);
      throw rollback;
    })
  ).rejects.toBe(rollback);
});

it('refuses divergent catalogs and unknown journals without adopting them', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      await tx.unsafe(baseline);
      await tx`alter table accounts alter column name drop not null`;
      await expect(migrateDatabase(tx, 'adopt', 0)).rejects.toThrow('catalog diverges');
      const [journal] =
        await tx`select to_regclass('wealth_pillar_migrations.journal')::text as name`;
      expect(journal?.name).toBeNull();
      throw rollback;
    })
  ).rejects.toBe(rollback);
});

it('accepts verified indexes prepared after adoption and completes all migrations', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      await tx.unsafe(baseline);
      await migrateDatabase(tx, 'adopt');
      // CREATE INDEX CONCURRENTLY cannot run inside this rollback-only fixture;
      // its resulting catalog is identical to CREATE INDEX.
      for (const index of indexes) await tx.unsafe(index.sql);
      expect(await migrateDatabase(tx, 'migrate')).toEqual({ applied: 6, pending: 0 });
      await tx`set local search_path = pg_catalog`;
      expect(await migrateDatabase(tx, 'verify')).toEqual({ applied: 6, pending: 0 });
      throw rollback;
    })
  ).rejects.toBe(rollback);
});

it('refuses a prepared index with an unexpected definition', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      await tx.unsafe(baseline);
      await migrateDatabase(tx, 'adopt');
      await tx.unsafe(
        'CREATE INDEX bank_connections_account_idx ON public.bank_connections (group_id)'
      );
      await expect(migrateDatabase(tx, 'migrate')).rejects.toThrow('catalog diverges');
      throw rollback;
    })
  ).rejects.toBe(rollback);
});

it('stops the backfill if the legacy group list disagrees with membership', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      await tx.unsafe(baseline);
      await migrateDatabase(tx, 'adopt');
      await tx`insert into groups(id,name,user_ids) values('11111111-1111-4111-8111-111111111111','Synthetic',ARRAY['22222222-2222-4222-8222-222222222222'::uuid])`;
      await expect(migrateDatabase(tx, 'migrate')).rejects.toThrow('group_membership_mismatch');
      throw rollback;
    })
  ).rejects.toBe(rollback);
});

it('stops category exclusivity migration when existing owners have unresolved overlaps', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      await tx.unsafe(baseline);
      await migrateDatabase(tx, 'adopt');
      for (const index of indexes) await tx.unsafe(index.sql);
      await migrateDatabase(tx, 'migrate', 3);

      const groupId = '11111111-1111-4111-8111-111111111111';
      const userId = '22222222-2222-4222-8222-222222222222';
      await tx`insert into groups(id,name,user_ids) values(${groupId},'Synthetic',ARRAY[]::uuid[])`;
      await tx`insert into users(id,group_id,role,name,email,clerk_id)
        values(${userId},${groupId},'admin','Synthetic','overlap@example.test','overlap')`;
      await tx`insert into categories(key,label,icon,color,group_id)
        values('overlap_food','Food','Circle','#000000',${groupId})`;
      await tx`insert into budgets(description,amount,categories,user_id,group_id)
        values('First',10,'["overlap_food"]'::jsonb,${userId},${groupId}),
              ('Second',20,'["overlap_food"]'::jsonb,${userId},${groupId})`;

      await expect(migrateDatabase(tx, 'migrate')).rejects.toThrow(
        'Budget category exclusivity preflight failed'
      );
      throw rollback;
    })
  ).rejects.toBe(rollback);
});

it('stops category exclusivity migration when a closed-period snapshot has overlapping categories', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      await tx.unsafe(baseline);
      await migrateDatabase(tx, 'adopt');
      for (const index of indexes) await tx.unsafe(index.sql);
      await migrateDatabase(tx, 'migrate', 3);

      const groupId = '33333333-3333-4333-8333-333333333333';
      const userId = '44444444-4444-4444-8444-444444444444';
      await tx`insert into groups(id,name,user_ids) values(${groupId},'Synthetic',ARRAY[]::uuid[])`;
      await tx`insert into users(id,group_id,role,name,email,clerk_id)
        values(${userId},${groupId},'admin','Synthetic','history@example.test','history')`;
      await tx`insert into categories(key,label,icon,color,group_id)
        values('history_food','Food','Circle','#000000',${groupId})`;
      const snapshot = [
        { id: 'period-budget-a', categories: ['history_food'] },
        { id: 'period-budget-b', categories: ['history_food'] },
      ];
      await tx`insert into budget_periods(user_id,group_id,start_date,end_date,is_active,budgets_snapshot)
        values(${userId},${groupId},'2026-10-01','2026-10-31',false,${tx.json(snapshot)})`;

      await expect(migrateDatabase(tx, 'migrate')).rejects.toThrow(
        'Historical budget category preflight failed'
      );
      throw rollback;
    })
  ).rejects.toBe(rollback);
});

it('expands refresh state while old readers and writers continue to work', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      await migrateDatabase(tx, 'migrate', 4);
      await tx`insert into market_data_cache (symbol, data) values ('OLD', '[{"datetime":"2026-10-30","close":"10"}]')`;
      const [before] =
        await tx`select data, last_updated from market_data_cache where symbol='OLD'`;
      expect(await migrateDatabase(tx)).toEqual({ applied: 6, pending: 0 });
      const [after] = await tx`select data, last_updated from market_data_cache where symbol='OLD'`;
      expect(after).toEqual(before);
      await tx`insert into market_data_cache (symbol, data) values ('ROLLBACK_APP', '[]')`;
      const [fresh] = await tx`select last_checked_at, refresh_lease_until, refresh_lease_id
      from market_data_cache where symbol='ROLLBACK_APP'`;
      expect(fresh).toEqual({
        last_checked_at: null,
        refresh_lease_until: null,
        refresh_lease_id: null,
      });
      throw rollback;
    })
  ).rejects.toBe(rollback);
});
