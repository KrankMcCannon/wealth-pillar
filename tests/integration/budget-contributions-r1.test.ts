import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createPostgresClient } from '@/server/db/postgres-client';
import { db } from '@/server/db/drizzle';
import { getBudgetDetailPageData } from '@/server/use-cases/pages/budget-detail-page.use-case';
import { getReportPeriodDetailPageData } from '@/server/use-cases/pages/report-period-detail-page.use-case';
import type { User } from '@/lib/types';
import { migrateDatabase } from '../../scripts/db/migrations.mjs';

vi.mock('next/cache', () => ({ unstable_cache: (work: unknown) => work }));

const client = createPostgresClient(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const [group, owner, peer, budget, closed, active, mine, theirs, reserve, category] = Array.from(
  { length: 10 },
  () => randomUUID()
) as [string, string, string, string, string, string, string, string, string, string];
const key = 'budget_r1_food';
const viewer = (id: string) => ({ id, group_id: group, role: 'member' }) as User;
const envelope = {
  id: budget,
  user_id: owner,
  group_id: group,
  description: 'Food',
  type: 'monthly',
  icon: null,
  amount: 100,
  categories: [key],
  created_at: '2026-03-01T00:00:00Z',
  updated_at: '2026-03-01T00:00:00Z',
};

beforeAll(async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'synthetic-budget-contribution-secret');
  await client.begin(async (tx) => {
    await tx.unsafe(readFileSync('tests/integration/platform-prerequisites.sql', 'utf8'));
    await migrateDatabase(tx);
    await tx`insert into groups(id,name) values(${group},'One')`;
    await tx`insert into users(id,group_id,role,name,email,clerk_id) values
      (${owner},${group},'member','Owner','owner@example.test','r1-budget-owner'),
      (${peer},${group},'member','Peer','peer@example.test','r1-budget-peer')`;
    await tx`insert into accounts(id,name,type,group_id,user_ids,balance,liquidity) values
      (${mine},'Mine','payroll',${group},array[${owner}::uuid],1000,'spendable'),
      (${theirs},'Peer account','payroll',${group},array[${peer}::uuid],1000,'spendable'),
      (${reserve},'My reserve','savings',${group},array[${owner}::uuid],1000,'reserve')`;
    await tx`insert into categories(id,key,label,icon,color,group_id)
      values(${category},${key},'Food','Circle','#000000',${group})`;
    await tx`insert into budgets(id,description,amount,type,categories,user_id,group_id)
      values(${budget},'Food',100,'monthly',${client.json([key])},${owner},${group})`;
    await tx`insert into budget_periods(id,user_id,group_id,start_date,end_date,is_active,budgets_snapshot,spendable_spent,category_spending,snapshot_at)
      values(${closed},${owner},${group},'2026-03-01','2026-03-31',false,${client.json([envelope])},70,${client.json({ [key]: 70 })},now()),
      (${active},${owner},${group},'2026-04-01',null,true,null,null,null,null)`;
    await tx`alter table transactions disable trigger category_reference_guard`;
    await tx`alter table transactions disable trigger transactions_category_scope`;
    await tx`alter table transactions disable trigger trigger_validate_transaction_accounts`;
    await tx`insert into transactions(description,amount,type,category,date,account_id,to_account_id,user_id,group_id)
      values
      ('Ordinary',20.01,'expense',${key},'2026-04-03',${mine},null,${owner},${group}),
      ('Refund',3.02,'income',${key},'2026-04-04',${mine},null,${owner},${group}),
      ('Private incoming split',2.03,'transfer',${key},'2026-04-05',${theirs},${mine},${peer},${group}),
      ('Private funding',4.04,'transfer',${key},'2026-04-06',${mine},${reserve},${owner},${group}),
      ('Peer unrelated',200,'expense',${key},'2026-04-06',${theirs},null,${peer},${group}),
      ('Live history',40,'expense',${key},'2026-03-10',${mine},null,${owner},${group})`;
    await tx`alter table transactions enable trigger category_reference_guard`;
    await tx`alter table transactions enable trigger transactions_category_scope`;
    await tx`alter table transactions enable trigger trigger_validate_transaction_accounts`;
  });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await client.unsafe(
    'DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS auth CASCADE; DROP SCHEMA IF EXISTS extensions CASCADE; DROP SCHEMA IF EXISTS wealth_pillar_migrations CASCADE; DROP ROLE IF EXISTS anon; DROP ROLE IF EXISTS authenticated; DROP ROLE IF EXISTS service_role; DROP ROLE IF EXISTS pool_user;'
  );
  await client.end();
  await db.$client.end();
});

it('reconciles an active budget and its signed ledger page for a member without disclosing peer data', async () => {
  const page = await getBudgetDetailPageData(group, budget, viewer(owner), { category: key });
  expect(page.progress.spent).toBe(19);
  expect(page.contributionNet).toBe(19);
  expect(
    page.categoryBreakdown.map(({ key, spent, transactionCount }) => [key, spent, transactionCount])
  ).toEqual([[key, 19, 4]]);
  expect(page.contributionRows?.map(({ amount, kind }) => [amount, kind])).toEqual([
    [4.04, 'savings_transfer'],
    [-2.03, 'split_transfer'],
    [-3.02, 'income'],
    [20.01, 'expense'],
  ]);
  expect(JSON.stringify(page.contributionRows)).not.toMatch(/Private|Peer|account/);
  expect(JSON.stringify(page.contributionRows)).not.toContain(theirs);
  await expect(getBudgetDetailPageData(group, budget, viewer(peer))).rejects.toThrow();
});

it('distinguishes frozen historical aggregates from live contributions and rejects a different member', async () => {
  const page = await getReportPeriodDetailPageData(group, closed, viewer(owner), { category: key });
  expect(page.hasSavedSnapshot).toBe(true);
  expect(page.storedAmounts.categorySpending).toEqual({ [key]: 70 });
  expect(page.liveAmounts.categorySpending).toEqual({ [key]: 40 });
  expect(page.liveContributions?.rows).toEqual([
    { date: '2026-03-10', category: key, amount: 40, kind: 'expense', description: 'Live history' },
  ]);
  await expect(
    getReportPeriodDetailPageData(group, closed, viewer(peer), { category: key })
  ).rejects.toThrow();
});

it('keeps a fully compensated category in the live historical detail without changing the saved snapshot', async () => {
  // Exercise an already-recorded reversal without changing today's write guard.
  await client.begin(async (tx) => {
    await tx`alter table transactions disable trigger trigger_validate_transaction_accounts`;
    await tx`
    insert into transactions(description,amount,type,category,date,account_id,user_id,group_id)
    values ('Expense reversal',-40,'expense',${key},'2026-03-11',${mine},${owner},${group})
  `;
    await tx`alter table transactions enable trigger trigger_validate_transaction_accounts`;
  });
  const page = await getReportPeriodDetailPageData(group, closed, viewer(owner), { category: key });
  expect(page.storedAmounts.categorySpending).toEqual({ [key]: 70 });
  expect(page.categoryRows).toMatchObject([{ key, total: 0 }]);
  expect(page.liveContributions?.rows.map(({ amount }) => amount)).toEqual([-40, 40]);
});
