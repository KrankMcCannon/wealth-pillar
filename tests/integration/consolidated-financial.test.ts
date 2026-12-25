import { writeTestQuotes } from './market-data-fixture';
import {
  listMemberTransferOptions,
  postMemberTransfer,
  setMemberTransferDestination,
} from '@/server/use-cases/transactions/member-transfers';
import { sendToMemberAction } from '@/features/transactions/actions/member-transfer-actions';
import { getCategoryManagementAction } from '@/features/categories/actions/category-actions';
import { getGroupUsersUseCase } from '@/server/use-cases/groups/groups.use-cases';
import {
  createInvestmentAction,
  updateInvestmentAction,
} from '@/features/investments/actions/investment-actions';
import { InvestmentRepository } from '@/server/repositories/investment.repository';
import {
  addInvestmentUseCase,
  getInvestmentsOverviewUseCase,
} from '@/server/use-cases/investments/investment.use-cases';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '@/server/db/drizzle';
import { createPostgresClient } from '@/server/db/postgres-client';
import { migrateDatabase } from '../../scripts/db/migrations.mjs';
import {
  executeFinancialOperation,
  readFinancialOperation,
} from '@/server/use-cases/shared/financial-operation';
import {
  createTransactionAction,
  updateTransactionAction,
  deleteTransactionAction,
} from '@/features/transactions/actions/transaction-actions';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { RecurringRepository } from '@/server/repositories/recurring.repository';
import { PortfolioSnapshotRepository } from '@/server/repositories/portfolio-snapshot.repository';
import { updateAccountUseCase } from '@/server/use-cases/accounts/account.use-cases';
import { createBudgetAction, deleteBudgetAction } from '@/features/budgets/actions/budget-actions';
import {
  closePeriodAction,
  getActivePeriodAction,
} from '@/features/budgets/actions/budget-period-actions';
import { getBudgetsPageData } from '@/server/use-cases/pages/budgets-page.use-case';
import { getBudgetDetailPageData } from '@/server/use-cases/pages/budget-detail-page.use-case';
import { BudgetsRepository } from '@/server/repositories/budgets.repository';
import { financialTransaction } from '@/server/repositories/db-executor';
import { GroupsRepository } from '@/server/repositories/groups.repository';
import { createTransactionUseCase } from '@/server/use-cases/transactions/create-transaction.use-case';
import { bulkCreateTransactionsUseCase } from '@/server/use-cases/transactions/bulk-create-transactions.use-case';
import { runDurableAction } from '@/lib/server-action/run-durable-action';
import { recalculateAccountBalanceUseCase } from '@/server/use-cases/accounts/account.use-cases';
import type { User } from '@/lib/types';
import type { Account } from '@/lib/types';
import { transactionVisibilityPredicate } from '@/server/ledger/visibility-predicate';
import { transactionInvolvesUser } from '@/server/ledger';
import { RecentActivityRepository } from '@/server/repositories/recent-activity.repository';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';
import { resolveAccountLiquidity } from '@/lib/utils/account-classification';
import { getReserveContributions } from '@/server/use-cases/pages/reserve-contributions-page.use-case';
import { fetchTransactionsWindow } from '@/server/use-cases/pages/transactions-page.use-case';
import { getDashboardSections } from '@/server/use-cases/pages/dashboard.use-case';
import {
  getAccountDetailPageData,
  getAccountsPageData,
} from '@/server/use-cases/pages/accounts-page.use-case';

const session = vi.hoisted(() => ({ actor: null as User | null }));
const cache = vi.hoisted(() => ({ invalidate: vi.fn() }));
vi.mock('@/lib/auth/cached-auth', () => ({ getCurrentUser: vi.fn(async () => session.actor) }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('next/cache', () => ({
  revalidateTag: cache.invalidate,
  updateTag: cache.invalidate,
  unstable_cache: (fn: unknown) => fn,
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

const client = createPostgresClient(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const group = randomUUID();
const foreignGroup = randomUUID();
const actorId = randomUUID();
const otherId = randomUUID();
const account = randomUUID();
const destination = randomUUID();
const actor = {
  id: actorId,
  group_id: group,
  role: 'admin',
  name: 'Synthetic',
  email: 'synthetic@example.test',
  clerk_id: 'synthetic',
} as User;

it('rolls back budget mutations with their owning transaction', async () => {
  const budget = await BudgetsRepository.create(
    {
      description: 'Rollback',
      amount: '10.00',
      categories: ['synthetic_food'],
      user_id: actorId,
      group_id: group,
    },
    db
  );
  await expect(
    financialTransaction(async (tx) => {
      await BudgetsRepository.update(budget.id, { amount: '20.00' }, tx, { groupId: group });
      throw new Error('rollback');
    })
  ).rejects.toThrow('rollback');
  expect(Number((await BudgetsRepository.getById(budget.id))?.amount)).toBe(10);
  await expect(
    financialTransaction(async (tx) => {
      await BudgetsRepository.delete(budget.id, tx, { groupId: group });
      throw new Error('rollback');
    })
  ).rejects.toThrow('rollback');
  expect(await BudgetsRepository.getById(budget.id)).not.toBeNull();
});

it('allows one budget per category and owner while permitting the same category for another owner', async () => {
  const secondOwner = randomUUID();
  await client`insert into users(id,group_id,role,name,email,clerk_id)
    values(${secondOwner},${group},'member','Second','second@example.test',${secondOwner})`;

  const firstBudget = await BudgetsRepository.create(
    {
      description: 'First groceries',
      amount: '100.00',
      categories: ['synthetic_food'],
      user_id: actorId,
      group_id: group,
    },
    db
  );

  await expect(
    BudgetsRepository.create(
      {
        description: 'Duplicate groceries',
        amount: '50.00',
        categories: ['synthetic_food'],
        user_id: actorId,
        group_id: group,
      },
      db
    )
  ).rejects.toMatchObject({
    cause: expect.objectContaining({
      code: '23505',
      constraint_name: 'budget_categories_user_category_key',
    }),
  });

  const secondBudget = await BudgetsRepository.create(
    {
      description: 'Second owner groceries',
      amount: '75.00',
      categories: ['synthetic_food'],
      user_id: secondOwner,
      group_id: group,
    },
    db
  );
  expect(firstBudget.user_id).not.toBe(secondBudget.user_id);
});

it('closes without reopening a cycle and deletes the last live budget without altering the ledger or saved cycle', async () => {
  const ownerId = randomUUID();
  await client`insert into users(id,group_id,role,name,email,clerk_id)
    values(${ownerId},${group},'member','Owner','owner@example.test',${ownerId})`;
  await client`update accounts set user_ids=array_append(user_ids,${ownerId}::uuid) where id=${account}`;
  const liveBudget = await BudgetsRepository.create(
    {
      description: 'Only food budget',
      amount: '100.00',
      categories: ['synthetic_food'],
      user_id: ownerId,
      group_id: group,
    },
    db
  );
  const cycleId = randomUUID();
  await client`insert into budget_periods(id,user_id,group_id,start_date,is_active)
    values(${cycleId},${ownerId},${group},'2026-10-01',true)`;
  session.actor = { ...actor, id: ownerId, role: 'member' };
  const transaction = await createTransactionAction(
    { ...input(), user_id: ownerId, date: '2026-10-02' },
    randomUUID()
  );
  expect(transaction.error).toBeNull();

  session.actor = { ...actor, role: 'member' };
  expect((await closePeriodAction(ownerId, cycleId, '2026-10-31')).data).toBeNull();
  expect((await deleteBudgetAction(liveBudget.id)).data).toBeNull();

  session.actor = { ...actor, id: otherId, group_id: foreignGroup };
  expect((await closePeriodAction(ownerId, cycleId, '2026-10-31')).data).toBeNull();
  expect((await deleteBudgetAction(liveBudget.id)).data).toBeNull();
  expect(await BudgetsRepository.getById(liveBudget.id)).not.toBeNull();

  session.actor = actor;
  const closed = await closePeriodAction(ownerId, cycleId, '2026-10-31', 'it', randomUUID());
  expect(closed).toEqual({ data: { id: cycleId }, error: null });
  expect((await getActivePeriodAction(ownerId, 'it')).data).toBeNull();
  const saved = await client`select * from budget_periods where user_id=${ownerId}`;
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({
    id: cycleId,
    is_active: false,
    budgets_snapshot: [expect.objectContaining({ id: liveBudget.id })],
  });
  const inactive = await getBudgetsPageData(group, actor);
  expect(inactive.budgetsByUser[ownerId]).toMatchObject({
    activePeriod: undefined,
    budgets: [],
    periodStart: null,
    periodEnd: null,
  });
  expect(inactive.chartViewModelsByUser).not.toHaveProperty(ownerId);
  expect((await BudgetsRepository.getByUser(ownerId)).map(({ id }) => id)).toEqual([liveBudget.id]);
  await expect(getBudgetDetailPageData(group, liveBudget.id, actor)).rejects.toThrow();
  const ledger = await client`select * from transactions where id=${transaction.data!.id}`;
  expect(ledger).toHaveLength(1);
  const operationId = randomUUID();
  const deleted = await deleteBudgetAction(liveBudget.id, 'it', operationId);
  expect(deleted).toEqual({ data: { id: liveBudget.id }, error: null });
  expect(await deleteBudgetAction(liveBudget.id, 'en', operationId)).toEqual(deleted);
  expect(await BudgetsRepository.getByUser(ownerId)).toEqual([]);
  expect(await client`select * from budget_categories where budget_id=${liveBudget.id}`).toEqual(
    []
  );
  expect(
    await client`select budget_id, category_key from budget_period_categories where period_id=${cycleId}`
  ).toEqual([{ budget_id: liveBudget.id, category_key: 'synthetic_food' }]);
  expect(await client`select * from budget_periods where user_id=${ownerId}`).toEqual(saved);
  expect(await client`select * from transactions where id=${transaction.data!.id}`).toEqual(ledger);

  const prepared = await createBudgetAction(
    {
      description: 'Prepared for the next cycle',
      amount: 80,
      type: 'monthly',
      categories: ['synthetic_food'],
      user_id: ownerId,
    },
    'it',
    randomUUID()
  );
  expect(prepared.error).toBeNull();
  expect(await BudgetsRepository.getByUser(ownerId)).toHaveLength(1);
  expect((await getBudgetsPageData(group, actor)).budgetsByUser[ownerId]?.budgets).toEqual([]);
  expect(await client`select * from budget_periods where user_id=${ownerId}`).toEqual(saved);
});

it('keeps historical budget category assignments indexed and rejects snapshot overlaps', async () => {
  const periodId = randomUUID();
  const first = {
    id: randomUUID(),
    description: 'Historical food',
    amount: 100,
    type: 'monthly',
    icon: null,
    categories: ['synthetic_food'],
    user_id: actorId,
    group_id: group,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
  };
  await client`insert into budget_periods(id,user_id,group_id,start_date,end_date,is_active,budgets_snapshot)
    values(${periodId},${actorId},${group},'2026-11-01','2026-11-30',false,${client.json([first])})`;

  const assignments = await client`
    select period_id,budget_id,category_key,position
    from budget_period_categories where period_id=${periodId}`;
  expect(assignments).toEqual([
    expect.objectContaining({
      period_id: periodId,
      budget_id: first.id,
      category_key: 'synthetic_food',
      position: 1,
    }),
  ]);

  const duplicate = {
    ...first,
    id: randomUUID(),
    description: 'Second historical food',
  };
  await expect(
    client`update budget_periods set budgets_snapshot=${client.json([first, duplicate])}
      where id=${periodId}`
  ).rejects.toMatchObject({ constraint_name: 'budget_period_categories_pkey' });
});

it('rolls back account, recurring and portfolio writes with their owning transaction', async () => {
  const seriesId = randomUUID();
  await expect(
    financialTransaction(async (tx) => {
      await updateAccountUseCase(account, { name: 'Uncommitted' });
      await RecurringRepository.create(
        {
          id: seriesId,
          description: 'Synthetic',
          amount: '10.00',
          type: 'expense',
          category: 'synthetic_food',
          account_id: account,
          start_date: '2026-11-01',
          frequency: 'monthly',
          user_ids: [actorId],
        },
        tx
      );
      await PortfolioSnapshotRepository.upsertMany(
        [{ user_id: actorId, snapshot_date: '2026-11-01', value: '10.00' }],
        tx
      );
      throw new Error('rollback');
    })
  ).rejects.toThrow('rollback');
  expect((await AccountsRepository.findById(account))?.name).toBe('Source');
  expect(await RecurringRepository.findById(seriesId)).toBeNull();
  expect(await PortfolioSnapshotRepository.findByUserIds([actorId])).toEqual([]);
});
const input = () => ({
  description: 'Synthetic expense',
  amount: 0.01,
  type: 'expense' as const,
  category: 'synthetic_food',
  date: '2026-11-01',
  user_id: actorId,
  account_id: account,
  group_id: group,
});

beforeAll(async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_synthetic_reserve_cursor_fixture');
  vi.stubEnv('DB_DURABLE_OPERATIONS', 'true');
  vi.stubEnv('DB_RELATIONAL_READS', 'true');
  await client.begin(async (tx) => {
    await tx.unsafe(readFileSync('tests/integration/platform-prerequisites.sql', 'utf8'));
    await migrateDatabase(tx);
  });
});
beforeEach(async () => {
  cache.invalidate.mockReset();
  session.actor = actor;
  await client.unsafe(
    'TRUNCATE groups, users, orphan_users, market_data_cache, available_shares CASCADE'
  );
  await client`insert into groups(id,name,user_ids) values(${group},'Synthetic',ARRAY[]::uuid[]),(${foreignGroup},'Other',ARRAY[]::uuid[])`;
  await client`insert into users(id,group_id,role,name,email,clerk_id) values(${actorId},${group},'admin','Synthetic','a@example.test','synthetic'),(${otherId},${foreignGroup},'member','Other','b@example.test','other')`;
  await client`insert into accounts(id,name,type,group_id,user_ids,balance,liquidity) values(${account},'Source','payroll',${group},ARRAY[${actorId}]::uuid[],0,'spendable'),(${destination},'Destination','savings',${group},ARRAY[${actorId}]::uuid[],0,'reserve')`;
  await client`insert into categories(key,label,icon,color,group_id) values('synthetic_food','Synthetic','Circle','#000000',${group})`;
});
afterAll(async () => {
  session.actor = null;
  vi.unstubAllEnvs();
  await client.unsafe(
    'DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS auth CASCADE; DROP SCHEMA IF EXISTS extensions CASCADE; DROP SCHEMA IF EXISTS wealth_pillar_migrations CASCADE; DROP ROLE anon; DROP ROLE authenticated; DROP ROLE service_role; DROP ROLE pool_user;'
  );
  await client.end();
  await db.$client.end();
});

it('persists one effect for concurrent submissions and replays the authoritative revision', async () => {
  const operation = randomUUID();
  const results = await Promise.all(
    Array.from({ length: 10 }, () => createTransactionAction(input(), operation))
  );
  expect(results.every((result) => !result.error)).toBe(true);
  expect(new Set(results.map((result) => result.data?.id)).size).toBe(1);
  expect(
    new Set(results.map((result) => result.data?.accountBalanceVersions?.[account])).size
  ).toBe(1);
  const [ledger] = await client`select count(*)::int as count from transactions`;
  const [balance] =
    await client`select balance::text as balance,balance_version::text as revision from accounts where id=${account}`;
  expect(ledger?.count).toBe(1);
  expect(balance).toMatchObject({ balance: '-0.01', revision: '1' });
  expect(await readFinancialOperation(actor, 'createTransactionAction', operation)).toMatchObject({
    status: 'committed',
    result: results[0],
  });
  expect((await createTransactionAction({ ...input(), amount: 1 }, operation)).error).toBeTruthy();
});

it('returns both trigger-updated balance revisions and keeps the original transfer receipt on replay', async () => {
  const operationId = randomUUID();
  const intent = {
    ...input(),
    type: 'transfer' as const,
    to_account_id: destination,
    amount: 0.03,
  };
  const created = await createTransactionAction(intent, operationId);
  expect(created).toMatchObject({
    error: null,
    data: {
      amount: 0.03,
      accountBalances: { [account]: -0.03, [destination]: 0.03 },
      accountBalanceVersions: { [account]: '1', [destination]: '1' },
    },
  });
  const result = await createTransactionAction(
    { ...intent, account_id: destination, to_account_id: account, amount: 0.01 },
    randomUUID()
  );
  expect(result).toMatchObject({
    error: null,
    data: {
      accountBalances: { [account]: -0.02, [destination]: 0.02 },
      accountBalanceVersions: { [account]: '2', [destination]: '2' },
    },
  });
  const persisted = await client`
    select id, balance::text as balance, balance_version::text as version from accounts
    where id in (${account}, ${destination})`;
  expect(persisted).toEqual(
    expect.arrayContaining([
      { id: account, balance: '-0.02', version: '2' },
      { id: destination, balance: '0.02', version: '2' },
    ])
  );
  expect(await createTransactionAction(intent, operationId)).toEqual(created);
  expect((await client`select count(*)::int as count from transactions`)[0]?.count).toBe(2);
});

const createInvestmentIntent = (operationId: string) =>
  createInvestmentAction(
    {
      name: 'Synthetic lot',
      symbol: 'AAA',
      currency: 'EUR',
      amount: 100,
      shares_acquired: 2,
      created_at: '2026-11-01',
    },
    operationId
  );

// Both the plain and prepared durable-action paths must deduplicate by intent,
// never by payload. A retry of either intent must return its original receipt.
it.each([
  {
    resource: 'transaction',
    kind: 'createTransactionAction',
    submit: (operationId: string) => createTransactionAction(input(), operationId),
    persistedIds: async () => (await client`select id from transactions`).map((row) => row.id),
    expectedBalance: '-0.02',
  },
  {
    resource: 'investment',
    kind: 'createInvestmentAction',
    submit: createInvestmentIntent,
    persistedIds: async () => (await client`select id from investments`).map((row) => row.id),
    expectedBalance: '0.00',
  },
])(
  'preserves distinct $resource intents with identical payloads',
  async ({ kind, submit, persistedIds, expectedBalance }) => {
    const firstId = randomUUID();
    const secondId = randomUUID();
    const [first, second, firstRetry, secondRetry] = await Promise.all([
      submit(firstId),
      submit(secondId),
      submit(firstId),
      submit(secondId),
    ]);
    expect(first).toMatchObject({ error: null, data: { id: expect.any(String) } });
    expect(second).toMatchObject({ error: null, data: { id: expect.any(String) } });
    expect(first.data?.id).not.toBe(second.data?.id);
    expect(firstRetry).toEqual(first);
    expect(secondRetry).toEqual(second);
    expect((await persistedIds()).sort()).toEqual([first.data?.id, second.data?.id].sort());
    const [persistedAccount] =
      await client`select balance::text as balance from accounts where id=${account}`;
    expect(persistedAccount?.balance).toBe(expectedBalance);
    expect(await readFinancialOperation(actor, kind, firstId)).toEqual({
      status: 'committed',
      outcome: 'applied',
      result: first,
    });
    expect(await readFinancialOperation(actor, kind, secondId)).toEqual({
      status: 'committed',
      outcome: 'applied',
      result: second,
    });
  }
);

it('does not disclose a stored receipt after account visibility is revoked', async () => {
  const operationId = randomUUID();
  const created = await createTransactionAction(input(), operationId);
  expect(created.error).toBeNull();
  const replacement = randomUUID();
  await client`insert into users(id,group_id,role,name,email,clerk_id) values(${replacement},${group},'member','Replacement','replacement@example.test','replacement')`;
  await client`update accounts set user_ids=ARRAY[${replacement}]::uuid[] where id=${account}`;
  await client`update users set role='member' where id=${actorId}`;
  const member = { ...actor, role: 'member' } as User;
  await expect(
    readFinancialOperation(member, 'createTransactionAction', operationId)
  ).rejects.toThrow();
  session.actor = member;
  expect((await createTransactionAction(input(), operationId)).error).toBeTruthy();
  expect((await client`select count(*)::int as count from transactions`)[0]?.count).toBe(1);
});

it('preserves a committed success when invalidation fails and reconciles edits/deletes', async () => {
  cache.invalidate.mockImplementation(() => {
    throw new Error('cache offline');
  });
  const created = await createTransactionAction(input(), randomUUID());
  expect(created.error).toBeNull();
  expect(created.data).toBeTruthy();
  const edited = await updateTransactionAction(created.data!.id, { amount: 0.03 }, randomUUID());
  expect(edited.error).toBeNull();
  const deletionId = randomUUID();
  const removed = await deleteTransactionAction(created.data!.id, deletionId);
  expect(removed.error).toBeNull();
  expect(await deleteTransactionAction(created.data!.id, deletionId)).toEqual(removed);
  expect((await AccountsRepository.findById(account))?.balance).toBe('0.00');
});

it('serializes one-off import links and rejects a different account', async () => {
  const seriesId = randomUUID();
  await RecurringRepository.create(
    {
      id: seriesId,
      description: 'One-off',
      amount: '10.00',
      type: 'expense',
      category: 'synthetic_food',
      account_id: account,
      start_date: '2026-11-01',
      frequency: 'once',
      user_ids: [actorId],
    },
    db
  );
  const row = {
    ...input(),
    amount: 10,
    rowId: 'one',
    recurring_series_id: seriesId,
    import_hash: 'a'.repeat(64),
  };
  await expect(
    bulkCreateTransactionsUseCase([{ ...row, account_id: destination }], actor)
  ).rejects.toThrow('RECURRING_NOT_AVAILABLE');
  const results = await Promise.allSettled([
    bulkCreateTransactionsUseCase([row], actor),
    bulkCreateTransactionsUseCase([{ ...row, import_hash: 'b'.repeat(64) }], actor),
  ]);
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(
    await client`select id from transactions where recurring_series_id=${seriesId}`
  ).toHaveLength(1);
});

it('rolls back rejected writes and retains the rejection receipt for replay', async () => {
  session.actor = actor;
  const operationId = randomUUID();
  const execute = vi.fn(async () => {
    await createTransactionUseCase(input());
    return { data: null, error: 'Rejected' };
  });
  const submit = () => runDurableAction('test.rejected', [input()], operationId, execute);
  expect(await submit()).toEqual({ data: null, error: 'Rejected' });
  expect(await submit()).toEqual({ data: null, error: 'Rejected' });
  expect(execute).toHaveBeenCalledTimes(1);
  expect(await client`select id from transactions`).toHaveLength(0);
  expect((await AccountsRepository.findById(account))?.balance).toBe('0.00');
  expect(await readFinancialOperation(actor, 'test.rejected', operationId)).toMatchObject({
    status: 'committed',
    outcome: 'rejected',
    result: { data: null, error: 'Rejected' },
  });
});

it('rolls back the operation identity and ledger together on failure', async () => {
  const operationId = randomUUID();
  await expect(
    executeFinancialOperation({
      actor,
      kind: 'test.rollback',
      operationId,
      payload: input(),
      execute: async () => {
        await createTransactionUseCase(input());
        throw new Error('forced rollback');
      },
    })
  ).rejects.toThrow('forced rollback');
  expect(await readFinancialOperation(actor, 'test.rollback', operationId)).toEqual({
    status: 'unknown',
  });
  expect(await client`select id from transactions`).toHaveLength(0);
  expect((await AccountsRepository.findById(account))?.balance).toBe('0.00');
  expect(cache.invalidate).not.toHaveBeenCalled();
});

it('uses normalized associations and authoritative user membership', async () => {
  expect((await AccountsRepository.findByUser(actorId)).map((row) => row.id).sort()).toEqual(
    [account, destination].sort()
  );
  expect((await GroupsRepository.getByUserIds([actorId])).map((row) => row.id)).toEqual([group]);
  const budget = await BudgetsRepository.create(
    {
      description: 'Synthetic',
      amount: '10.00',
      categories: ['synthetic_food'],
      user_id: actorId,
      group_id: group,
    },
    db
  );
  expect((await BudgetsRepository.getById(budget.id))?.categories).toEqual(['synthetic_food']);
  await expect(
    client`update accounts set user_ids=ARRAY[${otherId}]::uuid[] where id=${account}`
  ).rejects.toMatchObject({ code: '23503' });
  await expect(
    client`update users set group_id=${foreignGroup} where id=${actorId}`
  ).rejects.toMatchObject({ code: '23503' });
  await client`select verify_association_backfill()`;
});

it('keeps the legacy group membership usable across concurrent joins, moves and deletion', async () => {
  const ids = [randomUUID(), randomUUID()] as const;
  const concurrent = createPostgresClient(process.env.DATABASE_URL!, {
    max: 2,
    onnotice: () => {},
  });
  try {
    await Promise.all(
      ids.map(
        (id) => concurrent`insert into users(id,group_id,role,name,email,clerk_id)
      values(${id},${group},'member','Synthetic',${`${id}@example.test`},${id})`
      )
    );
    let [legacy] = await client`select user_ids from groups where id=${group}`;
    expect(new Set(legacy?.user_ids)).toEqual(new Set([actorId, ...ids]));
    expect(new Set((await getGroupUsersUseCase(group)).map((user) => user.id))).toEqual(
      new Set([actorId, ...ids])
    );
    await client`update users set group_id=${foreignGroup} where id=${ids[0]}`;
    await client`delete from users where id=${ids[1]}`;
    [legacy] = await client`select user_ids from groups where id=${group}`;
    expect(legacy?.user_ids).toEqual([actorId]);
    expect((await getGroupUsersUseCase(group)).map((user) => user.id)).toEqual([actorId]);
    const [other] = await client`select user_ids from groups where id=${foreignGroup}`;
    expect(new Set(other?.user_ids)).toEqual(new Set([otherId, ids[0]]));
  } finally {
    await concurrent.end();
  }
});

it('refuses cross-group and revoked authorization and keeps lookup isolated', async () => {
  const operationId = randomUUID();
  const created = await createTransactionAction(input(), operationId);
  expect(created.error).toBeNull();
  const foreignActor = { ...actor, id: otherId, group_id: foreignGroup, role: 'member' as const };
  expect(
    await readFinancialOperation(foreignActor, 'createTransactionAction', operationId)
  ).toEqual({ status: 'unknown' });
  session.actor = foreignActor;
  expect((await createTransactionAction(input(), randomUUID())).error).toBeTruthy();
  await client`update users set role='member' where id=${actorId}`;
  session.actor = actor;
  expect((await createTransactionAction(input(), randomUUID())).error).toBeTruthy();
});

it('recalculates the complete exact ledger under the account lock', async () => {
  await Promise.all(
    Array.from({ length: 10 }, () => createTransactionAction(input(), randomUUID()))
  );
  await client`update accounts set balance='99.99' where id=${account}`;
  const result = await recalculateAccountBalanceUseCase(account);
  expect(result.balance).toBe(-0.1);
  expect((await client`select sum(amount)::text as total from transactions`)[0]?.total).toBe(
    '0.10'
  );
  const [state] = await db.execute(
    sql`select balance::text as balance from accounts where id=${account}::uuid`
  );
  expect(state?.balance).toBe('-0.10');
});

it('matches activity SQL to the domain for all shared, ownerless and transfer combinations', async () => {
  const members = [actorId, randomUUID()];
  const accounts = ([[], [members[0]], [members[1]], members] as string[][]).flatMap((userIds) =>
    ['spendable', 'reserve'].map(
      (liquidity) =>
        ({ id: randomUUID(), user_ids: userIds, liquidity, type: 'payroll' }) as Account
    )
  );
  const rows = accounts.flatMap((source) =>
    accounts
      .filter((destination) => destination.id !== source.id)
      .flatMap((destination) =>
        [null, ...members].flatMap((userId) =>
          [0, 1].map((amount) => ({
            key: randomUUID(),
            account_id: source.id,
            to_account_id: destination.id,
            type: 'transfer' as const,
            user_id: userId,
            amount,
            category: 'synthetic_food',
            date: '2026-11-01',
          }))
        )
      )
  );
  const accountScope = accounts.map((account) => ({
    ...account,
    spendable: resolveAccountLiquidity(account) === 'spendable',
  }));
  const result = await db.execute<{ key: string; user_id: string; visible: boolean | null }>(sql`
    with account_scope as(select * from jsonb_to_recordset(${JSON.stringify(accountScope)}::jsonb) as a(id uuid,user_ids uuid[],spendable boolean)),
    entries as(select * from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(key text,account_id uuid,to_account_id uuid,type text,user_id uuid,amount numeric))
    select t.key,scope.user_id,${transactionVisibilityPredicate(sql`scope.user_id`)} as visible
    from entries t cross join jsonb_array_elements_text(${JSON.stringify(members)}::jsonb) member
    cross join lateral(select member.value::uuid as user_id) scope
    left join account_scope source on source.id=t.account_id left join account_scope destination on destination.id=t.to_account_id
  `);
  const expected = new Map<string, import('@/server/ledger/aggregate').LedgerEntry>(
    rows.map((row) => [row.key, row])
  );
  for (const row of result)
    expect(Boolean(row.visible)).toBe(
      transactionInvolvesUser(expected.get(row.key)!, row.user_id, accounts)
    );
});

it('treats search wildcards and backslashes as literal transaction text', async () => {
  await client`insert into transactions(description,amount,type,category,date,account_id,user_id,group_id)
    values ('Sconto 50%_a\\b',1,'expense','synthetic_food','2026-11-01',${account},${actorId},${group}),
      ('Sconto 50XXa-b',1,'expense','synthetic_food','2026-11-01',${account},${actorId},${group})`;
  const result = await TransactionsRepository.getByGroup(group, { searchQuery: '50%_a\\b' });
  expect(result.data.map((row: { description: string }) => row.description)).toEqual([
    'Sconto 50%_a\\b',
  ]);
});

it('returns bounded activity and keyset pages across null and microsecond timestamps', async () => {
  await expect(TransactionsRepository.getByGroup(group, { offset: 1 })).rejects.toThrow(
    'Offset pagination requires an explicit total'
  );
  await client`insert into transactions(description,amount,type,category,date,account_id,user_id,group_id,created_at)
    select 'Synthetic page',0.01,'expense','synthetic_food','2026-11-01',${account},${actorId},${group},
      case when n>70 then null else '2026-11-01 12:00:00+00'::timestamptz+n*interval '1 microsecond' end from generate_series(1,130) n`;
  const accounts = await AccountsRepository.findByGroup(group);
  const recent = await RecentActivityRepository.byGroupScopes(group, [actorId], accounts);
  expect(recent.all).toHaveLength(3);
  expect(recent.byUserId[actorId]).toHaveLength(3);
  const ids = new Set<string>();
  let cursor:
    import('@/server/repositories/transactions.repository').TransactionCursorAfter | undefined;
  let pages = 0;
  do {
    const page = await TransactionsRepository.getByGroup(group, {
      ...(cursor ? { cursorAfter: cursor } : {}),
      limit: 50,
      countTotal: true,
    });
    expect(page.total).toBe(130);
    expect(page.data.length).toBeLessThanOrEqual(50);
    for (const row of page.data) {
      expect(ids.has(row.id)).toBe(false);
      ids.add(row.id);
    }
    pages++;
    if (!page.hasMore) break;
    const last = page.data.at(-1)!;
    cursor = { date: last.date, createdAt: last.created_at, id: last.id };
  } while (pages < 10);
  expect(ids.size).toBe(130);
  expect(pages).toBe(3);
});

it('reconciles signed reserve contributions without disclosing raw member entries', async () => {
  const memberId = randomUUID();
  const memberAccount = randomUUID();
  await client`insert into users(id,group_id,role,name,email,clerk_id)
    values(${memberId},${group},'member','Reserve member','reserve@example.test',${memberId})`;
  await client`insert into accounts(id,name,type,group_id,user_ids,balance,liquidity)
    values(${memberAccount},'Private account','payroll',${group},ARRAY[${memberId}]::uuid[],0,'spendable')`;
  await client`insert into transactions(description,amount,type,category,date,account_id,to_account_id,user_id,group_id,created_at)
    values ('Private note incoming',12,'transfer','synthetic_food','2026-11-18',${memberAccount},${destination},${memberId},${group},'2026-11-18T12:00:00.001001Z'),
           ('Private note withdrawal',5,'transfer','synthetic_food','2026-11-18',${destination},${memberAccount},${actorId},${group},'2026-11-18T12:00:00.001003Z'),
           ('Not reserve',11,'transfer','synthetic_food','2026-11-18',${memberAccount},${account},${memberId},${group},null)`;
  await client`insert into transactions(description,amount,type,category,date,account_id,to_account_id,user_id,group_id,created_at)
    select 'Private note series',0.01,'transfer','synthetic_food','2026-11-18',
           ${memberAccount},${destination},${memberId},${group},'2026-11-18T12:00:00Z'::timestamptz+n*interval '1 microsecond'
    from generate_series(1,31) n`;
  const window = { startDate: '2026-11-01', endDate: '2026-11-30' };
  const full = await getReserveContributions(actor, window);
  expect(full?.total).toEqual({ deposits: 12.31, withdrawals: 5, net: 7.31, count: 33 });
  expect(full?.rows).toHaveLength(30);
  const last = await getReserveContributions(actor, { ...window, cursor: full!.next! });
  expect(last?.total).toEqual(full?.total);
  expect(last?.rows).toHaveLength(3);
  expect(last?.next).toBeNull();

  const member = { ...actor, id: actorId, role: 'member' as const };
  const own = await getReserveContributions(member, window);
  expect(own?.total).toEqual({ deposits: 12.31, withdrawals: 0, net: 12.31, count: 32 });
  expect(own?.rows[0]).toEqual({ date: '2026-11-18', value: 12 });
  expect(own?.rows[1]).toEqual({ date: '2026-11-18', value: 0.01 });
  expect(JSON.stringify(own)).not.toContain('Private note');
  expect(JSON.stringify(own)).not.toContain(memberAccount);
  expect(await getReserveContributions(member, { ...window, member: memberId })).toBeNull();
  expect(await getReserveContributions(actor, { ...window, member: otherId })).toBeNull();
  expect(await getReserveContributions(actor, { ...window, startDate: '2026-11-31' })).toBeNull();
  // Exercise the former aggregate limit with distinct dates and categories.
  await client`insert into transactions(description,amount,type,category,date,account_id,to_account_id,user_id,group_id)
    select 'Synthetic volume',0.01,'transfer','synthetic_food',('2026-11-18'::date - n),
      ${memberAccount},${destination},${memberId},${group} from generate_series(1,5001) n`;
  const start = performance.now();
  const old = await TransactionsRepository.aggregateByGroup(
    group,
    {
      startDate: new Date('2010-01-01'),
      endDate: new Date('2026-11-30'),
      reserveViewerId: null,
      aggregateLimit: 5001,
    },
    db
  );
  const oldMs = performance.now() - start;
  const nextStart = performance.now();
  const large = await getReserveContributions(actor, { ...window, startDate: '2010-01-01' });
  const newMs = performance.now() - nextStart;
  expect(old).toHaveLength(5001);
  expect(large?.total).toEqual({ deposits: 62.32, withdrawals: 5, net: 57.32, count: 5034 });
  process.stdout.write(
    `Synthetic reserve benchmark: old aggregate ${oldMs.toFixed(1)}ms, totals and page ${newMs.toFixed(1)}ms\n`
  );

  const legacy = await fetchTransactionsWindow(
    group,
    { ...window, dateRange: 'custom', reserve: true },
    member
  );
  expect(legacy.transactions).toEqual([]);
});

it('loads only the requested Home activity scope and excludes rows after the Rome day', async () => {
  const { financialDateKey, financialDateTime } = await import('@/lib/utils/financial-date');
  const today = financialDateTime(new Date());
  for (const [description, date] of [
    ['Posted Home row', financialDateKey(today)],
    ['Future Home row', financialDateKey(today.plus({ days: 1 }))],
  ] as const) {
    await client`insert into transactions(description,amount,type,category,date,account_id,user_id,group_id)
      values(${description},1,'expense','synthetic_food',${date},${account},${actorId},${group})`;
  }
  const visible = await RecentActivityRepository.byGroupScopes(
    group,
    [actorId],
    await AccountsRepository.findByGroup(group),
    { includeGroup: false, today: financialDateKey(today) }
  );
  expect(visible.all).toEqual([]);
  expect(visible.byUserId[actorId]?.map((transaction) => transaction.description)).toEqual([
    'Posted Home row',
  ]);
});

it('keeps dashboard, accounts and account activity consistent after create, edit and delete', async () => {
  const assertBalances = async (expected: number) => {
    const slices = getDashboardSections(group, actor);
    const [dashboard, accounts] = await Promise.all([
      slices.balances,
      getAccountsPageData(group, [actorId], actor),
      slices.users,
      slices.budgets,
      slices.upcoming,
      slices.recent,
    ]);
    expect(dashboard.spendableBalanceAll).toBe(expected);
    expect(dashboard.spendableByUserId[actorId]).toBe(expected);
    expect(accounts.statsAll.spendableBalance).toBe(expected);
    expect(accounts.statsByUserId[actorId]?.spendableBalance).toBe(expected);
    expect(dashboard.accountBalances).toEqual(accounts.accountBalances);
  };
  const created = await createTransactionAction({ ...input(), amount: 1.25 }, randomUUID());
  expect(created.error).toBeNull();
  await assertBalances(-1.25);
  const detail = await getAccountDetailPageData(group, account, actor, actorId);
  expect(detail.transactions).toHaveLength(1);
  expect(detail.transactions[0]).toMatchObject({ id: created.data!.id, amount: 1.25 });

  expect(
    (await updateTransactionAction(created.data!.id, { amount: 2.5 }, randomUUID())).error
  ).toBeNull();
  await assertBalances(-2.5);
  expect((await deleteTransactionAction(created.data!.id, randomUUID())).error).toBeNull();
  await assertBalances(0);
});

it('removes a group without leaving financial references or stale membership', async () => {
  expect((await createTransactionAction(input(), randomUUID())).error).toBeNull();
  await client`delete from groups where id=${group}`;
  expect(await client`select id from accounts where group_id=${group}`).toHaveLength(0);
  expect(await client`select id from transactions where group_id=${group}`).toHaveLength(0);
  expect((await client`select group_id from users where id=${actorId}`)[0]?.group_id).toBeNull();
});

it('returns only the authenticated group category usage from the migrated database', async () => {
  await client`insert into categories(key,label,icon,color,group_id)
    values('foreign_food','Synthetic','Circle','#000000',${foreignGroup})`;
  await client`insert into budgets(description,amount,type,categories,user_id,group_id)
    values('Foreign synthetic budget',10,'monthly','["foreign_food"]'::jsonb,${otherId},${foreignGroup})`;
  expect((await createTransactionAction(input(), randomUUID())).error).toBeNull();
  const own = await getCategoryManagementAction();
  expect(own.error).toBeNull();
  expect(own.data?.usedCategoryKeys).toEqual(['synthetic_food']);
  expect(own.data?.categories.some((category) => category.key === 'foreign_food')).toBe(false);
  session.actor = { ...actor, id: otherId, group_id: foreignGroup, role: 'member' };
  const foreign = await getCategoryManagementAction();
  expect(foreign.data?.usedCategoryKeys).toEqual(['foreign_food']);
  expect(foreign.data?.categories.some((category) => category.key === 'synthetic_food')).toBe(
    false
  );
  session.actor = null;
  expect((await getCategoryManagementAction()).data).toBeNull();
});

it('rejects a category owned by another group at the database boundary', async () => {
  await client`insert into categories(key,label,icon,color,group_id) values('foreign_food','Synthetic','Circle','#000000',${foreignGroup})`;
  expect(
    (await createTransactionAction({ ...input(), category: 'foreign_food' }, randomUUID())).error
  ).toBeTruthy();
  expect(await client`select id from transactions`).toHaveLength(0);
});

it('uses a repeatable portfolio read when a write changes positions and invalidates history', async () => {
  const lot = await addInvestmentUseCase({
    user_id: actorId,
    name: 'Synthetic lot',
    symbol: 'AAA',
    currency: 'EUR',
    amount: 100,
    shares_acquired: 2,
    created_at: '2026-11-01',
  });
  await PortfolioSnapshotRepository.upsertMany(
    [{ user_id: actorId, snapshot_date: '2026-11-02', value: '90' }],
    db
  );
  await writeTestQuotes('AAA', [{ datetime: '2026-11-03', close: '60' }]);
  const find = InvestmentRepository.findByUser.bind(InvestmentRepository);
  const spy = vi
    .spyOn(InvestmentRepository, 'findByUser')
    .mockImplementationOnce(async (...args) => {
      const rows = await find(...args);
      // Client has its own PostgreSQL connection. It commits before the overview reads history.
      await client.begin(async (other) => {
        await other`update investments set amount=500, shares_acquired=3 where id=${lot!.id}`;
        await other`delete from portfolio_value_snapshots where user_id=${actorId}`;
      });
      return rows;
    });
  try {
    const overview = await getInvestmentsOverviewUseCase(actorId);
    expect(overview.summary).toMatchObject({
      totalInvested: 100,
      totalCurrentValue: 120,
      totalReturn: 20,
    });
    expect(overview.portfolioHistory).toContainEqual({ date: '2026-11-02', value: 90 });
    const after = await getInvestmentsOverviewUseCase(actorId);
    expect(after.summary).toMatchObject({
      totalInvested: 500,
      totalCurrentValue: 180,
      totalReturn: -320,
    });
    expect(after.portfolioHistory.some((point) => point.date === '2026-11-02')).toBe(false);
  } finally {
    spy.mockRestore();
  }
});

it('prepares FX outside the command lock, rejects a competing stale edit and replays without FX', async () => {
  const lot = await addInvestmentUseCase({
    user_id: actorId,
    name: 'Synthetic lot',
    symbol: 'AAA',
    currency: 'EUR',
    amount: 100,
    shares_acquired: 2,
    created_at: '2026-11-01',
  });
  const base = {
    id: lot!.id,
    name: 'Synthetic lot',
    symbol: 'AAA',
    amount: 120,
    shares_acquired: 2,
    tax_paid: 0,
    expectedVersion: lot!.updated_at?.toISOString() ?? null,
    created_at: '2026-11-01',
  };
  const missingVersion = await updateInvestmentAction(
    { ...base, currency: 'EUR', expectedVersion: undefined },
    randomUUID()
  );
  expect(missingVersion.errorCode).toBe('INVESTMENT_VERSION_CONFLICT');
  let release!: () => void;
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const fetcher = vi.fn(async () => {
    entered();
    await waiting;
    return Response.json([{ base: 'USD', quote: 'EUR', date: '2026-10-30', rate: 0.86 }]);
  });
  vi.stubGlobal('fetch', fetcher);
  const operation = randomUUID();
  const early = updateInvestmentAction({ ...base, currency: 'USD' }, operation);
  try {
    await reached;
    const winnerId = randomUUID();
    const winner = await updateInvestmentAction({ ...base, currency: 'EUR' }, winnerId);
    expect(winner.data?.currency).toBe('EUR');
    release();
    expect((await early).errorCode).toBe('INVESTMENT_VERSION_CONFLICT');
    expect(await readFinancialOperation(actor, 'updateInvestmentAction', operation)).toMatchObject({
      status: 'committed',
      result: { data: null, errorCode: 'INVESTMENT_VERSION_CONFLICT' },
    });
    expect(
      Number((await InvestmentRepository.findByIdAndUser(base.id, actorId))?.currency_rate)
    ).toBe(1);
    // A replay of this successful FX change must not call the provider again.
    const fx = {
      ...base,
      expectedVersion: new Date(winner.data!.updated_at!).toISOString(),
      currency: 'USD',
    };
    const fxId = randomUUID();
    const amended = await updateInvestmentAction(fx, fxId);
    expect(amended.data?.currency).toBe('USD');
    expect(Number(amended.data?.currency_rate)).toBe(0.86);
    fetcher.mockRejectedValue(new Error('offline'));
    expect(await updateInvestmentAction(fx, fxId)).toEqual(amended);
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    release();
    await early;
    vi.unstubAllGlobals();
  }
});

async function memberPair() {
  vi.stubEnv('WP_MEMBER_TRANSFERS', 'true');
  // The suite truncates all groups between cases; restore the migration-owned category.
  await client`insert into groups(id,name,user_ids)
    values('00000000-0000-0000-0000-000000000000','System',ARRAY[]::uuid[]) on conflict do nothing`;
  await client`insert into categories(key,label,icon,color,group_id)
    values('wp_member_transfer','Transfer','Circle','#555555','00000000-0000-0000-0000-000000000000') on conflict do nothing`;

  const a = { ...actor, id: randomUUID(), role: 'member' } as User;
  const b = { ...actor, id: randomUUID(), role: 'member' } as User;
  const stranger = { ...actor, id: randomUUID(), role: 'member' } as User;
  const source = randomUUID();
  const target = randomUUID();
  await client`insert into users(id,group_id,role,name,email,clerk_id) values
    (${a.id},${group},'member','Alice','alice@example.test',${a.id}),
    (${b.id},${group},'member','Bob','bob@example.test',${b.id}),
    (${stranger.id},${group},'member','Stranger','stranger@example.test',${stranger.id})`;
  await client`insert into accounts(id,name,type,group_id,user_ids,balance,liquidity) values
    (${source},'Alice private','payroll',${group},ARRAY[${a.id}]::uuid[],100,'spendable'),
    (${target},'Bob private','payroll',${group},ARRAY[${b.id}]::uuid[],50,'spendable')`;
  const consent = (person: User, id: string | null) =>
    executeFinancialOperation({
      actor: person,
      kind: 'testMemberConsent',
      payload: [id],
      execute: async () => {
        await setMemberTransferDestination(person, id);
        return true;
      },
    });
  const send = (
    person: User,
    sourceAccountId: string,
    recipientId: string,
    amount: string,
    operationId = randomUUID()
  ) => {
    const intent = { sourceAccountId, recipientId, amount };
    return executeFinancialOperation({
      actor: person,
      kind: 'testMemberSend',
      payload: [intent],
      operationId,
      execute: () => postMemberTransfer(person, intent),
    });
  };
  const balances = async () => {
    const [row] = await client`select
      (select balance from accounts where id=${source})::text as source,
      (select balance from accounts where id=${target})::text as target`;
    return row;
  };
  return { a, b, stranger, source, target, consent, send, balances };
}

it('posts both directions under concurrency, replays once and exposes only the owned leg', async () => {
  const { a, b, stranger, source, target, consent, send, balances } = await memberPair();
  await expect(consent(b, source)).rejects.toThrow('MEMBER_TRANSFER_UNAVAILABLE');
  await Promise.all([consent(a, source), consent(b, target)]);
  const options = await listMemberTransferOptions(a);
  expect(options).toEqual({
    accounts: [{ id: source, name: 'Alice private' }],
    recipients: [{ id: b.id, name: 'Bob' }],
    receivingAccountId: source,
  });
  expect(JSON.stringify(options)).not.toContain(target);
  const op = randomUUID();
  const [out, back, duplicate] = await Promise.all([
    send(a, source, b.id, '12.34', op),
    send(b, target, a.id, '7.01'),
    send(a, source, b.id, '12.34', op),
  ]);
  expect(out).toEqual(duplicate);
  expect(out.transactionId).not.toEqual(back.transactionId);
  expect(await balances()).toEqual({ source: '94.67', target: '55.33' });
  expect(JSON.stringify(out)).not.toContain(target);
  await expect(send(a, source, b.id, '12.35', op)).rejects.toThrow('OPERATION_PAYLOAD_MISMATCH');

  const incoming = await fetchTransactionsWindow(group, {}, b);
  const received = incoming.transactions.find((r) => r.id === out.transactionId);
  expect(received).toMatchObject({
    account_id: '',
    to_account_id: target,
    member_transfer_direction: 'received',
  });
  expect(JSON.stringify(received)).not.toContain(source);
  expect(JSON.stringify(received)).not.toContain(a.id);
  const sent = (await fetchTransactionsWindow(group, {}, a)).transactions.find(
    (r) => r.id === out.transactionId
  );
  expect(sent).toMatchObject({
    account_id: source,
    to_account_id: null,
    member_transfer_direction: 'sent',
  });
  expect(JSON.stringify(sent)).not.toContain(target);
  expect((await fetchTransactionsWindow(group, { account: target }, a)).transactions).toHaveLength(
    0
  );
  expect((await fetchTransactionsWindow(group, {}, stranger)).transactions).toHaveLength(0);
  expect(
    (await getAccountDetailPageData(group, target, b)).transactions.map((row) => row.id)
  ).toContain(out.transactionId);
  await expect(getAccountDetailPageData(group, target, a)).rejects.toThrow('NOT_FOUND');
  const recent = await getDashboardSections(group, a).recent;
  expect(JSON.stringify(recent)).not.toContain(target);
  await expect(
    client`update transactions set amount=30 where id=${out.transactionId}`
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    client`delete from transactions where id=${out.transactionId}`
  ).rejects.toMatchObject({ code: '23514' });
});

it('serializes revocation and sends without moving any funds after revocation', async () => {
  const { a, b, source, target, consent, send, balances } = await memberPair();
  await expect(send(a, source, b.id, '6.00')).rejects.toThrow('MEMBER_TRANSFER_UNAVAILABLE');
  await expect(send(a, source, otherId, '6.00')).rejects.toThrow('MEMBER_TRANSFER_UNAVAILABLE');
  await consent(b, target);
  let entered!: () => void;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const revocation = executeFinancialOperation({
    actor: b,
    kind: 'testMemberConsent',
    payload: [null],
    execute: async () => {
      await setMemberTransferDestination(b, null);
      entered();
      await barrier;
      return true;
    },
  });
  await ready;
  const sending = send(a, source, b.id, '6.00');
  const denied = expect(sending).rejects.toThrow('MEMBER_TRANSFER_UNAVAILABLE');
  release();
  await Promise.all([revocation, denied]);
  expect(await balances()).toEqual({ source: '100.00', target: '50.00' });
  await consent(b, target);
  await client`update accounts set liquidity='reserve' where id=${target}`;
  await client`update accounts set liquidity='spendable' where id=${target}`;
  expect((await listMemberTransferOptions(a)).recipients).toEqual([]);
  await expect(send(a, source, b.id, '6.00')).rejects.toThrow('MEMBER_TRANSFER_UNAVAILABLE');
});

it('rolls back the durable receipt and both legs if a balance write fails', async () => {
  const { a, b, source, target, consent, balances } = await memberPair();
  await consent(b, target);
  const operationId = randomUUID();
  const intent = { sourceAccountId: source, recipientId: b.id, amount: '12.34' };
  session.actor = a;
  await client.unsafe(`create function test_fail_peer_balance() returns trigger language plpgsql as $$
    begin if NEW.id = '${target}'::uuid then raise exception 'test atomic rollback'; end if; return NEW; end $$;
    create trigger test_fail_peer_balance before update of balance on accounts for each row execute function test_fail_peer_balance()`);
  try {
    expect(await sendToMemberAction(intent, operationId)).toMatchObject({
      data: null,
      errorCode: 'OUTCOME_UNKNOWN',
    });
    expect(await balances()).toEqual({ source: '100.00', target: '50.00' });
    expect(await readFinancialOperation(a, 'sendToMemberAction', operationId)).toEqual({
      status: 'unknown',
    });
    expect(
      await client`select id from transactions where member_transfer_recipient_id=${b.id}`
    ).toEqual([]);
  } finally {
    await client.unsafe(
      'drop trigger test_fail_peer_balance on accounts; drop function test_fail_peer_balance()'
    );
  }
  expect(await sendToMemberAction(intent, operationId)).toMatchObject({ error: null });
  expect(await balances()).toEqual({ source: '87.66', target: '62.34' });
  expect(await sendToMemberAction(intent, operationId)).toMatchObject({ error: null });
  expect(await balances()).toEqual({ source: '87.66', target: '62.34' });
});

it('loads recurring evidence only for the chosen group, member and eligible ledger dates', async () => {
  const member = randomUUID();
  const peer = randomUUID();
  const memberAccount = randomUUID();
  const monthly = randomUUID();
  const once = randomUUID();
  const hidden = randomUUID();
  const peerSeries = randomUUID();

  await client`insert into users(id,group_id,role,name,email,clerk_id) values
    (${member},${group},'member','Member','rec-member@example.test',${member}),
    (${peer},${group},'member','Peer','rec-peer@example.test',${peer})`;
  await client`insert into accounts(id,name,type,group_id,user_ids,balance,liquidity) values
    (${memberAccount},'Member account','payroll',${group},ARRAY[${member}]::uuid[],0,'spendable')`;
  await client`insert into recurring_transactions
     (id,description,amount,type,category,account_id,user_ids,start_date,frequency,due_day)
     values (${monthly},'Monthly',10,'expense','synthetic_food',${memberAccount},ARRAY[${member}]::text[],'2026-01-01','monthly',1),
            (${once},'One-off',10,'expense','synthetic_food',${memberAccount},ARRAY[${member}]::text[],'2026-09-10','once',10),
            (${hidden},'Private account',10,'expense','synthetic_food',${account},ARRAY[${member}]::text[],'2026-01-01','monthly',1),
            (${peerSeries},'Other person',10,'expense','synthetic_food',${destination},ARRAY[${peer}]::text[],'2026-01-01','monthly',1)`;
  await client`insert into transactions
    (description,amount,type,category,date,account_id,user_id,group_id,recurring_series_id)
    values ('Past',10,'expense','synthetic_food','2026-09-01',${memberAccount},${member},${group},${monthly}),
           ('Today',10,'expense','synthetic_food','2026-10-01',${memberAccount},${member},${group},${monthly}),
           ('Later',10,'expense','synthetic_food','2026-11-01',${memberAccount},${member},${group},${monthly}),
           ('One-off ledger proof',10,'expense','synthetic_food','2026-09-10',${memberAccount},${member},${group},${once})`;

  const day = '2026-10-01';
  const self = await RecurringRepository.findForLedger({
    groupId: group,
    day,
    memberId: member,
    selectedUserId: peer,
  });
  expect(self.map((row) => row.series.id).sort()).toEqual([monthly, once].sort());
  expect(self.find((row) => row.series.id === monthly)?.recordedDates.sort()).toEqual([
    '2026-10-01',
    '2026-11-01',
  ]);
  expect(self.find((row) => row.series.id === once)?.recordedDates).toEqual(['2026-09-10']);
  expect(self.every((row) => row.accountName === 'Member account')).toBe(true);
  expect(
    await RecurringRepository.findForLedger({ groupId: foreignGroup, day, memberId: member })
  ).toEqual([]);
  const scopedAdmin = await RecurringRepository.findForLedger({
    groupId: group,
    day,
    selectedUserId: peer,
  });
  expect(scopedAdmin.map((row) => row.series.id)).toEqual([peerSeries]);
});

it('preserves imported notification movements and receipts without maintaining retired rules', async () => {
  const created = await createTransactionAction({ ...input(), amount: 12.34 }, randomUUID());
  expect(created.error).toBeNull();
  const id = created.data!.id;
  const importHash = 'notification:synthetic-retirement-fixture';
  await client`update transactions set import_hash=${importHash} where id=${id}`;
  await client`insert into categories(key,label,icon,color,group_id)
    values('retirement_reclassified','Reclassified','Circle','#000000',${group})`;
  const device = randomUUID();
  await client`insert into bank_connections(id,user_id,group_id,account_id,name,token_hash)
    values(${device},${actorId},${group},${account},'Historical fixture','not-a-real-credential')`;
  await client`insert into bank_notification_events
    (connection_id,user_id,group_id,account_id,fingerprint,payload,parsed,status,transaction_id)
    values(${device},${actorId},${group},${account},'historical-fingerprint',
    '{"provider":"revolut"}','{"description":"Historical merchant"}','imported',${id})`;

  const kind = 'reviewBankNotificationAction';
  const operationId = randomUUID();
  const historicalReceipt = { data: { id, accountBalances: { [account]: -12.34 } }, error: null };
  await executeFinancialOperation({
    actor,
    kind,
    operationId,
    payload: ['historical event'],
    execute: async () => historicalReceipt,
  });

  expect(
    (await updateTransactionAction(id, { category: 'missing_category' }, randomUUID())).error
  ).toBeTruthy();
  const updated = await updateTransactionAction(
    id,
    { category: 'retirement_reclassified' },
    randomUUID()
  );
  expect(updated).toMatchObject({
    error: null,
    data: { id, category: 'retirement_reclassified', accountBalances: { [account]: -12.34 } },
  });
  const rows = await client`select id, import_hash, amount::text, category from transactions`;
  expect(rows).toEqual([
    { id, import_hash: importHash, amount: '12.34', category: 'retirement_reclassified' },
  ]);
  expect(await client`select transaction_id from bank_notification_events`).toEqual([
    { transaction_id: id },
  ]);
  expect(await client`select id from bank_merchant_rules`).toHaveLength(0);
  expect(await readFinancialOperation(actor, kind, operationId)).toEqual({
    status: 'committed',
    outcome: 'applied',
    result: historicalReceipt,
  });
});

it('requires explicit account management and preserves archived ledger history', async () => {
  const { deleteAccountAction } = await import('@/features/accounts/actions/account-actions');
  const { FinancialResourcePolicy } =
    await import('@/server/permissions/financial-resource-policy');
  // Existing associations alone do not prove management authority.
  const policy = new FinancialResourcePolicy(actor);
  await financialTransaction(async (tx) => {
    expect(await policy.assertAccountManagement(account)).toBeNull();
    expect(await policy.assertAccountManagement(account, true)).not.toBeNull();
    await AccountsRepository.replaceManagers(account, group, [actorId], tx);
  });
  const result = await createTransactionAction({ ...input(), amount: 1 }, randomUUID());
  expect(result.error).toBeNull();
  expect((await deleteAccountAction(account, undefined, randomUUID())).error).toBeTruthy();
  expect(
    (await createTransactionAction({ ...input(), type: 'income', amount: 1 }, randomUUID())).error
  ).toBeNull();
  expect((await deleteAccountAction(account, undefined, randomUUID())).error).toBeNull();
  const [state] = await client`select archived_at from accounts where id=${account}`;
  expect(state?.archived_at).toBeTruthy();
  const [ledger] =
    await client`select count(*)::int as count from transactions where account_id=${account}`;
  expect(ledger?.count).toBe(2);
  expect((await createTransactionAction(input(), randomUUID())).error).toBeTruthy();
});

it('allows the last manager to resign and an administrator to explicitly assign a successor', async () => {
  const { updateAccountAction } = await import('@/features/accounts/actions/account-actions');
  const successor = randomUUID();
  await client`insert into users(id,group_id,role,name,email) values
    (${successor},${group},'member','Successor','successor@example.test')`;
  await AccountsRepository.replaceManagers(account, group, [actorId], db);
  expect(
    (
      await updateAccountAction(
        account,
        { relinquishManagement: true },
        false,
        undefined,
        randomUUID()
      )
    ).error
  ).toBeNull();
  expect(await AccountsRepository.managerIds(account, db)).toEqual([]);
  expect((await updateAccountAction(account, { name: 'Implicit' })).error).toBeTruthy();
  expect(
    (
      await updateAccountAction(
        account,
        { recoveryManagerId: successor },
        false,
        undefined,
        randomUUID()
      )
    ).error
  ).toBeNull();
  expect(await AccountsRepository.managerIds(account, db)).toEqual([successor]);
  expect((await updateAccountAction(account, { recoveryManagerId: actorId })).error).toBeTruthy();
});

it('retires an identity atomically without deleting shared movements or restoring access on retry', async () => {
  const { deleteUserUseCase } = await import('@/server/use-cases/users/user.use-cases');
  await AccountsRepository.replaceManagers(account, group, [actorId], db);
  const created = await createTransactionAction({ ...input(), amount: 2 }, randomUUID());
  expect(created.error).toBeNull();
  await deleteUserUseCase(actorId);
  await deleteUserUseCase(actorId);
  const [user] =
    await client`select clerk_id, deleted_at, historical_name, deleted_clerk_hash from users where id=${actorId}`;
  expect(user).toMatchObject({ clerk_id: null, historical_name: 'Synthetic' });
  expect(user?.deleted_at).toBeTruthy();
  expect(user?.deleted_clerk_hash).toBeTruthy();
  const [ledger] =
    await client`select user_id, amount::text as amount from transactions where id=${created.data!.id}`;
  expect(ledger).toMatchObject({ user_id: actorId, amount: '2.00' });
  expect(await AccountsRepository.managerIds(account, db)).toEqual([]);
  expect((await createTransactionAction(input(), randomUUID())).error).toBeTruthy();
});

it('keeps report context reads on one snapshot while a concurrent write commits', async () => {
  const { consistentFinancialRead } = await import('@/server/repositories/db-executor');
  await consistentFinancialRead(async () => {
    const before = await AccountsRepository.findById(account);
    await client`update accounts set name='Changed concurrently' where id=${account}`;
    const after = await AccountsRepository.findById(account);
    expect(after?.name).toBe(before?.name);
  });
  expect((await AccountsRepository.findById(account))?.name).toBe('Changed concurrently');
});
