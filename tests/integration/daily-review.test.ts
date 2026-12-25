import { writeTestQuotes } from './market-data-fixture';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { db } from '@/server/db/drizzle';
import { CategoriesRepository } from '@/server/repositories/categories.repository';
import { financialTransaction } from '@/server/repositories/db-executor';
import { MarketDataRepository } from '@/server/repositories/market-data.repository';
import { deleteCategoryAction } from '@/features/categories/actions/category-actions';
import { getCurrentUser } from '@/lib/auth/cached-auth';

vi.mock('@/lib/auth/cached-auth', () => ({ getCurrentUser: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/utils/cache-utils', () => ({ invalidateCategoryCaches: vi.fn() }));
vi.mock('@/lib/cache', () => ({ cached: (fn: unknown) => fn }));
const group = '00000000-0000-4000-8000-000000000001';
const otherGroup = '00000000-0000-4000-8000-000000000002';
const category = '00000000-0000-4000-8000-000000000003';
const tables = [
  'categories',
  'groups',
  'transactions',
  'budgets',
  'recurring_transactions',
  'budget_periods',
  'accounts',
  'users',
  'bank_connections',
  'bank_notification_events',
  'bank_merchant_rules',
  'market_data_cache',
];
beforeAll(async () => {
  for (const statement of [
    'CREATE TABLE groups (id uuid PRIMARY KEY)',
    'CREATE TABLE categories (id uuid PRIMARY KEY, key text UNIQUE, label text, icon text, color text, group_id uuid REFERENCES groups(id) ON DELETE CASCADE, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())',
    'CREATE TABLE transactions (category text, group_id uuid)',
    'CREATE TABLE budgets (categories jsonb, group_id uuid, id uuid DEFAULT gen_random_uuid(), user_id uuid)',
    'CREATE TABLE recurring_transactions (category text, account_id uuid)',
    'CREATE TABLE accounts (id uuid PRIMARY KEY, group_id uuid)',
    'CREATE TABLE users (id uuid PRIMARY KEY, group_id uuid)',
    'CREATE TABLE budget_periods (user_id uuid, group_id uuid, budgets_snapshot jsonb, category_spending jsonb)',
    'CREATE TABLE bank_connections (default_category text, group_id uuid)',
    'CREATE TABLE bank_notification_events (category text, group_id uuid)',
    'CREATE TABLE bank_merchant_rules (category text, group_id uuid)',
    "CREATE TABLE market_data_cache (symbol text PRIMARY KEY, data jsonb NOT NULL DEFAULT '[]', last_updated timestamptz NOT NULL DEFAULT now(), last_checked_at timestamptz, refresh_lease_until timestamptz, refresh_lease_id uuid)",
  ])
    await db.execute(sql.raw(statement));
  await db.execute(
    sql.raw(readFileSync('src/server/db/baseline/0007_market_catalog_retry.sql', 'utf8'))
  );
  const migration = readFileSync(
    'src/server/db/drizzle/0008_category_reference_guards.sql',
    'utf8'
  );
  await db.transaction(async (tx) => {
    for (const statement of migration.split('--> statement-breakpoint').filter((s) => s.trim()))
      await tx.execute(sql.raw(statement));
  });
  for (const statement of readFileSync(
    'src/server/db/drizzle/20261108230000_remove_bank_default_category.sql',
    'utf8'
  )
    .split('--> statement-breakpoint')
    .filter((part) => part.trim()))
    await db.execute(sql.raw(statement));
});
afterAll(async () => {
  await db.execute(sql.raw(`DROP TABLE ${tables.join(', ')} CASCADE`));
  await db.execute(
    sql`DROP FUNCTION public.category_reference_keys(uuid), public.guard_category_reference(), public.guard_category_delete()`
  );
  await db.$client.end();
});
beforeEach(async () => {
  await db.execute(sql.raw(`TRUNCATE ${tables.join(', ')}`));
  await db.execute(sql`INSERT INTO groups VALUES (${group})`);
  await db.execute(
    sql`INSERT INTO categories (id, key, label, group_id) VALUES (${category}, 'pets', 'Pets', ${group})`
  );
  await db.execute(sql`INSERT INTO accounts (id, group_id) VALUES (${group}, ${group})`);
  await db.execute(sql`INSERT INTO users (id, group_id) VALUES (${group}, ${group})`);
  vi.mocked(getCurrentUser).mockResolvedValue({ id: group, group_id: group } as never);
});
const references = [
  ['transaction', () => sql`INSERT INTO transactions VALUES ('pets', ${group})`],
  [
    'budget only',
    () => sql`INSERT INTO budgets (categories, group_id) VALUES ('["pets"]', ${group})`,
  ],
  ['recurring only', () => sql`INSERT INTO recurring_transactions VALUES ('pets', ${group})`],
  [
    'historical budget only',
    () =>
      sql`INSERT INTO budget_periods VALUES (${group}, NULL, '[{"categories":["pets"]}]', NULL)`,
  ],
  [
    'historical spending only',
    () => sql`INSERT INTO budget_periods VALUES (${group}, ${group}, NULL, '{"pets":17}')`,
  ],
  [
    'pending notification',
    () => sql`INSERT INTO bank_notification_events VALUES ('pets', ${group})`,
  ],
  ['merchant rule', () => sql`INSERT INTO bank_merchant_rules VALUES ('pets', ${group})`],
] as const;
it.each(references)(
  'protects a category referenced by %s on both server and database',
  async (_name, statement) => {
    await db.execute(statement());
    expect(await CategoriesRepository.usedKeys(group)).toEqual(['pets']);
    expect(await CategoriesRepository.usedKeys(otherGroup)).toEqual([]);
    expect(await deleteCategoryAction(category)).toEqual({
      data: null,
      error: 'errors.hasDependencies',
    });
    await expect(db.execute(sql`DELETE FROM categories WHERE id = ${category}`)).rejects.toThrow();
    expect(await CategoriesRepository.findById(category)).not.toBeNull();
  }
);
it('deletes unused categories and rejects writes with a removed key', async () => {
  expect(await deleteCategoryAction(category)).toEqual({ data: { id: category }, error: null });
  await expect(
    db.execute(sql`INSERT INTO budgets (categories, group_id) VALUES ('["pets"]', ${group})`)
  ).rejects.toThrow();
});
it('keeps foreign groups isolated and permits updates without changing valid references', async () => {
  vi.mocked(getCurrentUser).mockResolvedValue({ id: otherGroup, group_id: otherGroup } as never);
  expect((await deleteCategoryAction(category)).error).toBe('errors.permissionDenied');
  await db.execute(sql`INSERT INTO budgets (categories, group_id) VALUES ('["pets"]', ${group})`);
  await db.execute(sql`UPDATE budgets SET categories = '["pets"]'`);
});
async function waitForLock() {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const blocked = await db.execute(
      sql`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`
    );
    if (blocked.length) return;
    await delay(10);
  }
  throw new Error('Expected concurrent writer to wait for a category lock');
}
it.each(['reference-first', 'reference-first-direct', 'delete-first'])(
  'serializes category deletion and reference creation: %s',
  async (order) => {
    let entered!: () => void;
    let release!: () => void;
    const reached = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = db.transaction(async (tx) => {
      await tx.execute(
        order !== 'delete-first'
          ? sql`INSERT INTO budgets (categories, group_id) VALUES ('["pets"]', ${group})`
          : sql`DELETE FROM categories WHERE id = ${category}`
      );
      entered();
      await hold;
    });
    await reached;
    const second = (
      order === 'reference-first-direct'
        ? db.execute(sql`DELETE FROM categories WHERE id = ${category}`)
        : order === 'reference-first'
          ? CategoriesRepository.delete(category)
          : db.execute(
              sql`INSERT INTO budgets (categories, group_id) VALUES ('["pets"]', ${group})`
            )
    ).then(
      () => null,
      (error) => error
    );
    try {
      await waitForLock();
    } finally {
      release();
    }
    await first;
    expect(await second).toBeInstanceOf(Error);
    const remaining = await CategoriesRepository.findById(category);
    expect(Boolean(remaining)).toBe(order !== 'delete-first');
  }
);
it('preserves cached quotes and their timestamp on empty, invalid or unchanged refreshes', async () => {
  await writeTestQuotes('AAA', [{ datetime: '2026-10-30', close: '10' }]);
  const first = await MarketDataRepository.findBySymbol('AAA');
  const invalidToken = (await MarketDataRepository.tryClaimRefresh('AAA', 0))!;
  for (const values of [
    [],
    [{ datetime: '2026-02-30', close: 20 }],
    [{ datetime: '2026-11-02', close: 'broken' }],
  ]) {
    await expect(MarketDataRepository.completeRefresh('AAA', invalidToken, values)).rejects.toThrow(
      'No valid quotes'
    );
    expect(await MarketDataRepository.findBySymbol('AAA')).toEqual(first);
  }
  await MarketDataRepository.completeRefresh('AAA', invalidToken, [
    { datetime: '2026-10-30', close: '10' },
  ]);
  const unchanged = await MarketDataRepository.findBySymbol('AAA');
  expect(unchanged?.last_updated).toEqual(first?.last_updated);
  expect(unchanged?.last_checked_at).not.toBeNull();
  expect(unchanged?.data).toEqual(first?.data);
  await writeTestQuotes('AAA', [{ datetime: '2026-11-02', close: '12' }]);
  const updated = await MarketDataRepository.findBySymbol('AAA');
  expect(updated?.data).toEqual([
    { datetime: '2026-11-02', close: '12' },
    { datetime: '2026-10-30', close: '10' },
  ]);
});

it('does not prevent the parent group from cascading removal of its own catalog', async () => {
  await db.execute(sql`INSERT INTO budgets (categories, group_id) VALUES ('["pets"]', ${group})`);
  await db.execute(sql`DELETE FROM groups WHERE id = ${group}`);
  expect(await CategoriesRepository.findById(category)).toBeNull();
});

it('rolls back category writes through the owning financial executor', async () => {
  const id = '00000000-0000-4000-8000-000000000009';
  await expect(
    financialTransaction(async (tx) => {
      await CategoriesRepository.create(
        {
          id,
          key: 'rollback_category',
          label: 'Rollback',
          group_id: group,
          icon: '',
          color: '',
        },
        tx
      );
      throw new Error('force rollback');
    })
  ).rejects.toThrow('force rollback');
  expect(await CategoriesRepository.findById(id)).toBeNull();
});

it('removes device default categories and their trigger without blocking unrelated category deletion', async () => {
  expect(
    await db.execute(
      sql`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bank_connections' AND column_name='default_category'`
    )
  ).toHaveLength(0);
  expect(
    await db.execute(
      sql`SELECT 1 FROM pg_trigger WHERE tgrelid='bank_connections'::regclass AND NOT tgisinternal AND tgname='category_reference_guard'`
    )
  ).toHaveLength(0);
  await db.execute(sql`INSERT INTO bank_connections(group_id) VALUES (${group})`);
  expect(await CategoriesRepository.usedKeys(group)).toEqual([]);
  expect((await deleteCategoryAction(category)).error).toBeNull();
  for (const statement of readFileSync(
    'src/server/db/drizzle/20261108230000_remove_bank_default_category.sql',
    'utf8'
  )
    .split('--> statement-breakpoint')
    .filter((part) => part.trim()))
    await db.execute(sql.raw(statement));
  expect(
    await db.execute(
      sql`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bank_connections' AND column_name='default_category'`
    )
  ).toHaveLength(0);
});

it('merges FX overlap revisions without dropping older observations', async () => {
  const older = { datetime: '2025-08-01', close: 0.91 };
  await writeTestQuotes('EUR/CHF', [older, { datetime: '2026-11-20', close: 0.94 }]);
  const token = await MarketDataRepository.tryClaimRefresh('EUR/CHF', 0);
  expect(token).toBeTruthy();
  const revised = { datetime: '2026-11-20', close: 0.95 };
  const latest = { datetime: '2026-11-23', close: 0.96 };
  await MarketDataRepository.completeRefresh('EUR/CHF', token!, [revised, latest]);
  expect((await MarketDataRepository.findBySymbol('EUR/CHF'))?.data).toEqual([
    latest,
    revised,
    older,
  ]);
});

it('allows just one cold refresh and rejects expired or superseded writers', async () => {
  const leases = await Promise.all(
    Array.from({ length: 5 }, () => MarketDataRepository.tryClaimRefresh('LEASE', 60000))
  );
  const acquired = leases.filter((value): value is string => value !== null);
  expect(acquired).toHaveLength(1);
  const old = acquired[0]!;
  expect((await MarketDataRepository.findBySymbol('LEASE'))?.last_checked_at).toBeNull();
  await db.execute(
    sql`update market_data_cache set refresh_lease_until = now() - interval '1 second' where symbol = 'LEASE'`
  );
  const second = await MarketDataRepository.tryClaimRefresh('LEASE', 60000);
  expect(second).toBeTruthy();
  expect(
    await MarketDataRepository.completeRefresh('LEASE', old, [
      { datetime: '2026-10-30', close: '5' },
    ])
  ).toBeNull();
  const result = await MarketDataRepository.completeRefresh('LEASE', second!, [
    { datetime: '2026-10-30', close: '10' },
  ]);
  expect(result?.data).toEqual([{ datetime: '2026-10-30', close: '10' }]);
  expect(result?.last_checked_at).not.toBeNull();
  expect(await MarketDataRepository.tryClaimRefresh('LEASE', 60000)).toBeNull();
});

it('rotates 100 optional symbols despite 20 recurring gaps without verifying nonexistent quotes', async () => {
  await db.execute(sql`
    insert into market_data_cache (symbol, data, last_updated)
    select 'C' || lpad(n::text, 3, '0'), '[{"datetime":"2026-10-30","close":"10"}]', '2026-10-30Z'
    from generate_series(0, 99) n
  `);
  const touched = new Set<string>();
  for (let cycle = 0; cycle < 5; cycle++) {
    // At the next run gaps may be eligible again, but still must not monopolize it.
    await db.execute(sql`update market_data_cache set catalog_retry_at = now() - interval '1 minute'
      where catalog_retry_at is not null`);
    const batch = await MarketDataRepository.listOptionalCatalogBatch([]);
    expect(batch).toHaveLength(20);
    for (const symbol of batch) {
      expect(touched.has(symbol)).toBe(false);
      touched.add(symbol);
      const token = (await MarketDataRepository.tryClaimRefresh(symbol, 0, true))!;
      expect(token).toBeTruthy();
      if (symbol < 'C020') {
        expect(await MarketDataRepository.backoffCatalogGap(symbol, token)).toBe(true);
        expect(await MarketDataRepository.backoffCatalogGap(symbol, token)).toBe(false);
        expect((await MarketDataRepository.findBySymbol(symbol))?.last_checked_at).toBeNull();
      } else {
        expect(
          await MarketDataRepository.completeRefresh(symbol, token, [
            { datetime: '2026-10-30', close: '10' },
          ])
        ).not.toBeNull();
      }
    }
  }
  expect(touched.size).toBe(100);
  expect(await MarketDataRepository.findBySymbol('C000')).toEqual({
    symbol: 'C000',
    data: [{ datetime: '2026-10-30', close: '10' }],
    last_checked_at: null,
    last_updated: '2026-10-30T00:00:00.000Z',
  });
  const [count] = await db.execute(
    sql`select count(*)::int as n from market_data_cache where last_checked_at is not null`
  );
  expect(count?.n).toBe(80);
});

it('caps optional 404 delay, fences stale tokens and never cools down required refreshes', async () => {
  await writeTestQuotes('COOLDOWN', [{ datetime: '2026-10-30', close: '10' }]);
  for (const days of [1, 2, 4, 7, 7, 7]) {
    const token = (await MarketDataRepository.tryClaimRefresh('COOLDOWN', 0, true))!;
    expect(token).toBeTruthy();
    expect(await MarketDataRepository.backoffCatalogGap('COOLDOWN', token)).toBe(true);
    expect(await MarketDataRepository.listOptionalCatalogBatch([])).toEqual([]);
    expect(await MarketDataRepository.tryClaimRefresh('COOLDOWN', 0, true)).toBeNull();
    const [row] = await db.execute(
      sql`select round(extract(epoch from (catalog_retry_at - now()))/86400)::int as delay from market_data_cache where symbol='COOLDOWN'`
    );
    expect(row?.delay).toBe(days);
    if (days === 7) {
      const required = await MarketDataRepository.tryClaimRefresh('COOLDOWN', 0);
      expect(required).toBeTruthy();
      expect(await MarketDataRepository.backoffCatalogGap('COOLDOWN', token)).toBe(false);
      await db.execute(
        sql`update market_data_cache set refresh_lease_until=now() - interval '1 second' where symbol='COOLDOWN'`
      );
    }
    await db.execute(
      sql`update market_data_cache set catalog_retry_at=now() - interval '1 second' where symbol='COOLDOWN'`
    );
  }
  expect(await MarketDataRepository.listOptionalCatalogBatch(['COOLDOWN'])).toEqual([]);
  const token = (await MarketDataRepository.tryClaimRefresh('COOLDOWN', 0, true))!;
  await MarketDataRepository.completeRefresh('COOLDOWN', token, [
    { datetime: '2026-10-31', close: '11' },
  ]);
  const [after] = await db.execute(
    sql`select catalog_gap_count, catalog_retry_at from market_data_cache where symbol='COOLDOWN'`
  );
  expect(after).toEqual({ catalog_gap_count: 0, catalog_retry_at: null });
});
