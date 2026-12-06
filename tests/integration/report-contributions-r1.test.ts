import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createPostgresClient } from '@/server/db/postgres-client';
import { db } from '@/server/db/drizzle';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { CategoriesRepository } from '@/server/repositories/categories.repository';
import {
  getReportContributionsPage,
  parseReportContributionRequest,
} from '@/server/use-cases/pages/report-contributions-page.use-case';
import { getReportsPageDataUseCase } from '@/server/use-cases/pages/reports-page.use-case';
import { computeCategoryStats } from '@/server/use-cases/reports/report.logic';
import { getReportsTransactionsUseCase } from '@/server/use-cases/reports/reports.use-cases';
import { financialDateTime } from '@/lib/utils/financial-date';
import { moneyToMinorUnits } from '@/lib/utils/exact-money';
import type { User } from '@/lib/types';
import { migrateDatabase } from '../../scripts/db/migrations.mjs';

vi.mock('next/cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/cache')>()),
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

const client = createPostgresClient(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const group = randomUUID();
const otherGroup = randomUUID();
const admin = randomUUID();
const member = randomUUID();
const otherMember = randomUUID();
const outsider = randomUUID();
const memberAccount = randomUUID();
const counterpart = randomUUID();
const outsideAccount = randomUUID();
const category = randomUUID();
const viewer = (id: string, role: User['role']) => ({ id, group_id: group, role }) as User;
const request = { startDate: '2026-03-29', endDate: '2026-03-29', category };

beforeAll(async () => {
  vi.stubEnv('DB_RELATIONAL_READS', 'true');
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_local_report_contribution_cursor');
  await client.begin(async (tx) => {
    await tx.unsafe(readFileSync('tests/integration/platform-prerequisites.sql', 'utf8'));
    await migrateDatabase(tx);
    await tx`insert into groups(id,name) values(${group},'One'),(${otherGroup},'Two')`;
    await tx`insert into users(id,group_id,role,name,email,clerk_id) values
      (${admin},${group},'admin','Admin','a@example.test','r1-category-admin'),
      (${member},${group},'member','Member','b@example.test','r1-category-member'),
      (${otherMember},${group},'member','Counterpart','c@example.test','r1-category-counterpart'),
      (${outsider},${otherGroup},'member','Outside','d@example.test','r1-category-outside')`;
    await tx`insert into accounts(id,name,type,group_id,user_ids,balance,liquidity) values
      (${memberAccount},'Mine','payroll',${group},array[${member}::uuid],1000,'spendable'),
      (${counterpart},'Secret counterpart account','payroll',${group},array[${otherMember}::uuid],1000,'spendable'),
      (${outsideAccount},'Outside secret','payroll',${otherGroup},array[${outsider}::uuid],1000,'spendable')`;
    await tx`insert into categories(id,key,label,icon,color,group_id)
      values (${category},'r1_food','Synthetic food','Circle','#000000',${group})`;
    // Simulate older aliases and adjustments already in the ledger. The current write-side guard
    // remains enabled outside this transaction and is not changed by R1.
    await tx`alter table transactions disable trigger category_reference_guard`;
    await tx`alter table transactions disable trigger trigger_validate_transaction_accounts`;
    await tx`alter table transactions disable trigger transactions_category_scope`;
    await tx`insert into transactions(description,amount,type,category,date,created_at,account_id,user_id,group_id)
      select 'Ordinary ' || i, 0.10, 'expense',
        case i % 3 when 0 then 'r1_food' when 1 then 'R1_FOOD' else ${category}::text end,
        '2026-03-29', '2026-03-29 12:00:00+02'::timestamptz + i * interval '1 microsecond',
        ${memberAccount},${member},${group}
      from generate_series(1,35) i`;
    await tx`insert into transactions(description,amount,type,category,date,created_at,account_id,to_account_id,user_id,group_id)
      values
      ('Private transfer memo',1.25,'transfer','r1_food','2026-03-29',null,${memberAccount},${counterpart},${otherMember},${group}),
      ('Refund',0.30,'income','r1_food','2026-03-29',now(),${memberAccount},null,${member},${group}),
      ('Legacy debit adjustment',-0.07,'income','r1_food','2026-03-29',now(),${memberAccount},null,${member},${group}),
      ('Legacy credit adjustment',-5.00,'expense','r1_food','2026-03-29',now(),${memberAccount},null,${member},${group}),
      ('Other group',500,'expense','r1_food','2026-03-29',now(),${outsideAccount},null,${outsider},${otherGroup}),
      ('Outside date',500,'expense','r1_food','2026-03-30',now(),${memberAccount},null,${member},${group})`;
    await tx`alter table transactions enable trigger category_reference_guard`;
    await tx`alter table transactions enable trigger trigger_validate_transaction_accounts`;
    await tx`alter table transactions enable trigger transactions_category_scope`;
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

it('reconciles daily report aggregates and every paginated row for both scopes', async () => {
  const day = financialDateTime(request.startDate);
  const window = { start: day.startOf('day').toJSDate(), end: day.endOf('day').toJSDate() };
  const [{ transactions }, accounts, categories] = await Promise.all([
    getReportsTransactionsUseCase(group, { startDate: window.start, endDate: window.end }),
    AccountsRepository.findByGroup(group),
    CategoriesRepository.findAvailable(group),
  ]);

  for (const [actor, person, cents, rowCount] of [
    [viewer(admin, 'admin'), undefined, BigInt(-150), 36],
    [viewer(member, 'member'), member, BigInt(-18), 38],
  ] as const) {
    const overview = computeCategoryStats(transactions, categories, window, person, accounts);
    expect(overview.map(({ id, total }) => [id, moneyToMinorUnits(total)])).toEqual([
      [category, cents],
    ]);
    const first = await getReportContributionsPage(actor, request);
    expect(first.rows).toHaveLength(30);
    expect(first.next).toBeTruthy();
    await expect(
      getReportContributionsPage(viewer(admin, 'admin'), {
        ...request,
        endDate: '2026-03-30',
        after: first.next!,
      })
    ).rejects.toThrow('NOT_FOUND');
    expect(moneyToMinorUnits(first.total!)).toBe(cents);
    expect(first.contributionCount).toBe(rowCount);
    const second = await getReportContributionsPage(actor, { ...request, after: first.next! });
    const combined = [...first.rows, ...second.rows];
    expect(combined).toHaveLength(rowCount);
    expect(second.next).toBeNull();
    expect(combined.reduce((sum, row) => sum + moneyToMinorUnits(row.amount), BigInt(0))).toBe(
      cents
    );
    expect(new Set(combined.map((row) => row.description)).size).toBe(rowCount);
    if (person) {
      expect(combined.find(({ kind }) => kind === 'split_transfer')).toEqual({
        date: request.startDate,
        kind: 'split_transfer',
        amount: 1.25,
        description: null,
      });
      expect(JSON.stringify(combined)).not.toContain('Private transfer memo');
      expect(JSON.stringify(combined)).not.toContain(counterpart);
    }
    expect(JSON.stringify(combined)).not.toContain('Outside date');
    expect(JSON.stringify(combined)).not.toContain('Other group');
    expect(JSON.stringify(combined)).not.toContain('Refund');
  }
});

it('resolves scope and current role inside the transaction, before reading financial rows', async () => {
  await expect(
    getReportContributionsPage(viewer(member, 'member'), { ...request, member: otherMember })
  ).rejects.toThrow('NOT_FOUND');
  await expect(
    getReportContributionsPage(viewer(member, 'admin'), { ...request, member: otherMember })
  ).rejects.toThrow('NOT_FOUND');
  await expect(
    getReportContributionsPage(viewer(admin, 'admin'), { ...request, member: outsider })
  ).rejects.toThrow('NOT_FOUND');
  await expect(getReportContributionsPage(viewer(outsider, 'admin'), request)).rejects.toThrow(
    'NOT_FOUND'
  );
});

it('rejects invalid dates, reversed spans and malformed cursors as missing views', () => {
  for (const invalid of [
    { ...request, startDate: '2026-02-31' },
    { ...request, endDate: '2026-03-28' },
    { ...request, after: 'bad' },
    { ...request, member: 'not-an-identifier' },
  ]) {
    expect(parseReportContributionRequest(invalid)).toBeNull();
  }
});

it('reconciles the scoped R3 projections and both independent windows with R1 detail', async () => {
  for (const [actor, rankedCents, expenseCents, income] of [
    [viewer(admin, 'admin'), -150, 357, 5.3],
    [viewer(member, 'member'), -18, 482, 5.3],
    [viewer(otherMember, 'member'), 0, 0, 1.25],
  ] as const) {
    const result = await getReportsPageDataUseCase(group, [admin, member, otherMember], actor, {
      preset: 'custom',
      customStart: request.startDate,
      customEnd: request.endDate,
      ...(actor.id === member ? { memberUserId: otherMember } : {}),
    });
    expect(result.section.expenses).toBe(expenseCents / 100);
    expect(result.section.income).toBe(income);
    expect(result.comparison?.expenseDelta).toBe(rankedCents / 100);
    expect(result.comparison?.previousSpending).toBe(0);
    if (rankedCents) {
      const row = result.comparison!.drivers[0]!;
      const drilldown = await getReportContributionsPage(actor, {
        startDate: result.comparisonCurrentWindow!.start,
        endDate: result.comparisonCurrentWindow!.end,
        category: row.id,
      });
      expect(drilldown.total).toBe(row.current.total);
      expect(row.current.total).toBe(rankedCents / 100);
      expect(drilldown.contributionCount).toBe(row.current.contributionCount);
    }
    expect(JSON.stringify(result)).not.toContain('Private transfer memo');
    expect(result.comparisonWindow).toEqual({ start: '2026-03-28', end: '2026-03-28' });
  }
});

it('links the previous and current driver amounts to different exact R1 totals', async () => {
  const actor = viewer(admin, 'admin');
  const result = await getReportsPageDataUseCase(group, [admin, member, otherMember], actor, {
    preset: 'custom',
    customStart: '2026-03-30',
    customEnd: '2026-03-30',
  });
  const row = result.comparison!.drivers[0]!;
  expect(row).toMatchObject({
    id: category,
    previous: { total: -1.5, contributionCount: 36 },
    current: { total: 500, contributionCount: 1 },
    delta: 501.5,
  });
  expect(result.comparison?.expenseDelta).toBe(501.5);

  for (const [bounds, total] of [
    [result.comparisonWindow!, row.previous.total],
    [result.comparisonCurrentWindow!, row.current.total],
  ] as const) {
    const detail = await getReportContributionsPage(actor, {
      startDate: bounds.start,
      endDate: bounds.end,
      category: row.id,
    });
    expect(detail.total).toBe(total);
  }
});

it('includes the last day of the longer closed month in both the driver and its drill-down', async () => {
  await client`
    insert into transactions(description,amount,type,category,date,account_id,user_id,group_id)
    values ('Month end January',91.25,'expense','r1_food','2026-01-31',${memberAccount},${member},${group}),
           ('Month end February',34.57,'expense','r1_food','2026-02-28',${memberAccount},${member},${group})
  `;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-02T12:00:00Z'));
  try {
    const actor = viewer(admin, 'admin');
    for (const preset of ['last_month', 'custom'] as const) {
      const result = await getReportsPageDataUseCase(group, [admin, member, otherMember], actor, {
        preset,
        customStart: '2026-02-01',
        customEnd: '2026-02-28',
      });
      expect(result.comparisonMode).toBe('fullCalendar');
      expect(result.comparisonCurrentWindow).toEqual({ start: '2026-02-01', end: '2026-02-28' });
      expect(result.comparisonWindow).toEqual({ start: '2026-01-01', end: '2026-01-31' });
      expect(result.comparison?.expenseDelta).toBe(-56.68);
      expect(result.comparison?.drivers[0]).toMatchObject({
        previous: { total: 91.25, contributionCount: 1 },
        current: { total: 34.57, contributionCount: 1 },
        delta: -56.68,
      });
      const detail = await getReportContributionsPage(actor, {
        startDate: result.comparisonWindow!.start,
        endDate: result.comparisonWindow!.end,
        category,
      });
      expect(detail.total).toBe(91.25);
      expect(detail.rows[0]?.date).toBe('2026-01-31');
    }
  } finally {
    vi.useRealTimers();
  }
});

it('keeps a zero balance discoverable, counts movements, and reconciles the detail', async () => {
  // Exercise an already-recorded reversal without changing today's write guard.
  await client.begin(async (tx) => {
    await tx`alter table transactions disable trigger trigger_validate_transaction_accounts`;
    await tx`
    insert into transactions(description,amount,type,category,date,account_id,user_id,group_id)
    values ('Expense',12.34,'expense','r1_food','2026-04-04',${memberAccount},${member},${group}),
           ('Expense reversal',-12.34,'expense','r1_food','2026-04-04',${memberAccount},${member},${group})
  `;
    await tx`alter table transactions enable trigger trigger_validate_transaction_accounts`;
  });
  const day = '2026-04-04';
  for (const actor of [viewer(admin, 'admin'), viewer(member, 'member')]) {
    const result = await getReportsPageDataUseCase(group, [admin, member, otherMember], actor, {
      preset: 'custom',
      customStart: day,
      customEnd: day,
    });
    expect(result.section).toMatchObject({ expenses: 12.34, income: 12.34, netFlow: 0 });
    expect(result.section.topExpenses).toMatchObject([
      { id: category, total: 0, contributionCount: 2 },
    ]);
    expect(result.comparison?.drivers).toMatchObject([
      {
        id: category,
        current: { total: 0, contributionCount: 2 },
        previous: { total: 0, contributionCount: 0 },
        delta: 0,
      },
    ]);
    const detail = await getReportContributionsPage(actor, {
      category,
      startDate: day,
      endDate: day,
    });
    expect(detail).toMatchObject({ total: 0, contributionCount: 2 });
    expect(detail.rows.map((row) => row.amount).sort((a, b) => a - b)).toEqual([-12.34, 12.34]);
  }
});
