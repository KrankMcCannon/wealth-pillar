import { readFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import { createPostgresClient } from '@/server/db/postgres-client';
import { migrateDatabase, migrationFiles } from '../../scripts/db/migrations.mjs';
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
      expect(await migrateDatabase(tx, 'migrate')).toEqual({
        applied: migrationFiles().length,
        pending: 0,
      });
      await tx`set local search_path = pg_catalog`;
      expect(await migrateDatabase(tx, 'verify')).toEqual({
        applied: migrationFiles().length,
        pending: 0,
      });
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
      expect(await migrateDatabase(tx)).toEqual({ applied: migrationFiles().length, pending: 0 });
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

it('rehearses an explicit one-owner mapping without removing another owner’s historical assignment', async () => {
  await expect(
    client.begin(async (tx) => {
      await tx.unsafe(prerequisites);
      await migrateDatabase(tx, 'migrate', 3);

      const group = '00000000-0000-4000-8000-000000000101';
      const owner = '00000000-0000-4000-8000-000000000102';
      const other = '00000000-0000-4000-8000-000000000103';
      const preferred = '00000000-0000-4000-8000-000000000104';
      const redundant = '00000000-0000-4000-8000-000000000105';
      const otherBudget = '00000000-0000-4000-8000-000000000106';
      const overlappingCategory = 'synthetic_shared';
      const remainingCategory = 'synthetic_preserved';
      const original = [
        { id: preferred, categories: [overlappingCategory], amount: 100 },
        { id: redundant, categories: [overlappingCategory, remainingCategory], amount: 150 },
      ];
      const unaffected = [{ id: otherBudget, categories: [overlappingCategory], amount: 50 }];
      const duplicateOwnersSpending = { [overlappingCategory]: 12, [remainingCategory]: 4 };
      const otherSpending = { [overlappingCategory]: 7 };

      await tx`insert into groups(id,name,user_ids) values(${group},'Synthetic',ARRAY[]::uuid[])`;
      await tx`insert into users(id,group_id,role,name,email,clerk_id) values
        (${owner},${group},'admin','Fixture A','fixture-a@example.test','fixture-a'),
        (${other},${group},'member','Fixture B','fixture-b@example.test','fixture-b')`;
      await tx`insert into categories(key,label,icon,color,group_id) values
        (${overlappingCategory},'Shared','Circle','#000000',${group}),
        (${remainingCategory},'Preserved','Circle','#000000',${group})`;
      await tx`insert into budgets(id,description,amount,categories,user_id,group_id) values
        (${preferred},'Primary',100,${tx.json([overlappingCategory])},${owner},${group}),
        (${redundant},'Secondary',150,${tx.json([remainingCategory])},${owner},${group}),
        (${otherBudget},'Independent',50,${tx.json([overlappingCategory])},${other},${group})`;
      const target = await tx<{ id: string }[]>`insert into budget_periods
        (user_id,group_id,start_date,end_date,is_active,budgets_snapshot,category_spending)
        select ${owner},${group},d::date,d::date+27,false,${tx.json(original)},${tx.json(duplicateOwnersSpending)}
        from generate_series(timestamp '2025-01-01',timestamp '2025-10-01',interval '1 month') d
        returning id`;
      const [independent] = await tx<{ id: string }[]>`insert into budget_periods
        (user_id,group_id,start_date,end_date,is_active,budgets_snapshot,category_spending) values
        (${other},${group},'2025-01-01','2025-01-28',false,${tx.json(unaffected)},${tx.json(otherSpending)})
        returning id`;

      await expect(tx.savepoint((sp) => migrateDatabase(sp))).rejects.toThrow(
        '10 period/category overlaps need an explicit mapping'
      );
      expect(await migrateDatabase(tx, 'verify')).toEqual({
        applied: 4,
        pending: migrationFiles().length - 4,
      });

      // Scope the rehearsal by stable owner/budget/period identifiers, never by display name.
      const ids = target.map(({ id }) => id);
      const reconcile = () => tx`update public.budget_periods p
        set budgets_snapshot = (
          select jsonb_agg(case when item->>'id'=${redundant}
            then jsonb_set(item,'{categories}',(item->'categories') - ${overlappingCategory}::text)
            else item end order by position)
          from jsonb_array_elements(p.budgets_snapshot) with ordinality as snapshot(item,position)
        )
        where p.user_id=${owner} and p.id=any(${ids}::uuid[])
        and exists (select 1 from jsonb_array_elements(p.budgets_snapshot) i(item)
          where item->>'id'=${redundant} and (item->'categories') ? ${overlappingCategory})
        and exists (select 1 from jsonb_array_elements(p.budgets_snapshot) i(item)
          where item->>'id'=${preferred} and (item->'categories') ? ${overlappingCategory})
        returning p.id`;
      expect(new Set((await reconcile()).map(({ id }) => id))).toEqual(new Set(ids));
      expect(await reconcile()).toHaveLength(0);

      expect(await migrateDatabase(tx, 'migrate')).toEqual({
        applied: migrationFiles().length,
        pending: 0,
      });
      expect(await migrateDatabase(tx, 'verify')).toEqual({
        applied: migrationFiles().length,
        pending: 0,
      });
      const assignments = await tx`select period_id,budget_id from public.budget_period_categories
        where category_key=${overlappingCategory}`;
      expect(assignments).toHaveLength(11);
      expect(assignments.filter((row) => row.budget_id === preferred)).toHaveLength(10);
      expect(assignments).toContainEqual({ period_id: independent!.id, budget_id: otherBudget });
      const archives = await tx`select user_id,budgets_snapshot,category_spending
        from public.budget_periods where id=any(${[...ids, independent!.id]}::uuid[])`;
      for (const archive of archives) {
        expect(archive.budgets_snapshot).toEqual(
          archive.user_id === owner
            ? [original[0], { ...original[1], categories: [remainingCategory] }]
            : unaffected
        );
        expect(archive.category_spending).toEqual(
          archive.user_id === owner ? duplicateOwnersSpending : otherSpending
        );
      }
      const current = await tx`select user_id,budget_id from public.budget_categories
        where category_key=${overlappingCategory}`;
      expect(current).toHaveLength(2);
      expect(current).toContainEqual({ user_id: owner, budget_id: preferred });
      expect(current).toContainEqual({ user_id: other, budget_id: otherBudget });
      throw rollback;
    })
  ).rejects.toBe(rollback);
});
