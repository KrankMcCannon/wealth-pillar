import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Exercise the production IndexedDB registry in two real browser tabs. Only the
// network outcome lookup is replaced; no alternate storage implementation is used.
const source = readFileSync('src/lib/utils/pending-financial-operations.ts', 'utf8')
  .replace(/^import .*;$/gm, '')
  .replace(/^export /gm, '');
const script = ts.transpileModule(
  `(() => {\nconst DEADLINE_EXPIRED = Symbol('deadline-expired');\nconst getFinancialOperationAction = async () => ({data:{status:'unknown'},error:null});\n${source}\nObject.assign(window,{runPendingFinancialOperation,findPendingFinancialSlot,replayPendingFinancialOperation});\n})();`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }
).outputText;

test('retains the same pending operation across two tabs and reload', async ({ page, context }) => {
  await context.route('http://localhost:3100/it', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Operation registry</title>',
    })
  );
  const second = await context.newPage();
  for (const tab of [page, second]) {
    await tab.goto('/it');
    await tab.addScriptTag({ content: script });
  }
  const acquire = async (tab: typeof page) =>
    tab.evaluate(async () => {
      const run = (
        window as unknown as {
          runPendingFinancialOperation: (
            scope: string,
            kind: string,
            payload: unknown,
            execute: (id: string) => Promise<unknown>
          ) => Promise<unknown>;
        }
      ).runPendingFinancialOperation;
      let identity = '';
      await run('browser-test', 'test-command', { amount: '0.30' }, async (id) => {
        identity = id;
        return { data: null, error: 'uncertain', errorCode: 'OUTCOME_UNKNOWN' };
      });
      return identity;
    });
  const [first, concurrent] = await Promise.all([acquire(page), acquire(second)]);
  expect(first).toMatch(/^[0-9a-f-]{36}$/);
  expect(concurrent).toBe(first);
  await page.reload();
  await page.addScriptTag({ content: script });
  expect(await acquire(page)).toBe(first);
  const late = await page.evaluate(async () => {
    const run = (
      window as unknown as {
        runPendingFinancialOperation: (...args: unknown[]) => Promise<unknown>;
      }
    ).runPendingFinancialOperation;
    let firstId = '';
    let release!: () => void;
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const operation = run(
      'browser-test',
      'late-command',
      { amount: '0.40' },
      async (id: string) => {
        firstId = id;
        started();
        await gate;
        return { data: true, error: null };
      }
    );
    await ready;
    const timeout = Object.getOwnPropertySymbols(operation)[0]!;
    (operation as unknown as Record<symbol, () => void>)[timeout]!();
    release();
    await operation;
    let secondId = '';
    await run('browser-test', 'late-command', { amount: '0.40' }, async (id: string) => {
      secondId = id;
      return { data: null, error: 'uncertain', errorCode: 'OUTCOME_UNKNOWN' };
    });
    return { firstId, secondId };
  });
  // A definitive late response cleans up its completed attempt. The next
  // identical user submission must acquire a fresh operation identity.
  expect(late.secondId).not.toBe(late.firstId);
  await second.close();
});

test('blocks a different command in the same slot after reload without persisting payloads', async ({
  page,
  context,
}) => {
  await context.route('http://localhost:3100/it', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Operation registry</title>',
    })
  );
  await page.goto('/it');
  await page.addScriptTag({ content: script });
  const first = await page.evaluate(async () => {
    const run = (
      window as unknown as {
        runPendingFinancialOperation: (...args: unknown[]) => Promise<unknown>;
      }
    ).runPendingFinancialOperation;
    let id = '';
    await run(
      'group:owner',
      'edit',
      { name: 'confirmed-private-data' },
      (operationId: string) => {
        id = operationId;
        return { data: null, error: 'unknown', errorCode: 'OUTCOME_UNKNOWN' };
      },
      undefined,
      'account:1'
    );
    return id;
  });
  await page.reload();
  await page.addScriptTag({ content: script });
  const restored = await page.evaluate(async () => {
    type Command = { id: string; key: string; kind: string };
    const api = window as unknown as {
      replayPendingFinancialOperation: (
        ...args: unknown[]
      ) => Promise<{ data: unknown; errorCode?: string }>;
      findPendingFinancialSlot: (scope: string, slot: string) => Promise<Command | undefined>;
      runPendingFinancialOperation: (...args: unknown[]) => Promise<unknown>;
    };
    const same = await api.findPendingFinancialSlot('group:owner', 'account:1');
    const otherScope = await api.findPendingFinancialSlot('group:other', 'account:1');
    let sent = false;
    let blocked: string | null = null;
    try {
      await api.runPendingFinancialOperation(
        'group:owner',
        'edit',
        { name: 'different' },
        () => {
          sent = true;
          return { data: true, error: null };
        },
        undefined,
        'account:1'
      );
    } catch (error) {
      blocked = (error as { operation?: Command }).operation?.id ?? null;
    }
    const records = await new Promise<unknown[]>((resolve, reject) => {
      const open = indexedDB.open('wealth-pillar-operations', 1);
      open.onerror = reject;
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('pending', 'readonly');
        const all = tx.objectStore('pending').getAll();
        all.onsuccess = () => resolve(all.result);
        all.onerror = reject;
        tx.oncomplete = () => db.close();
      };
    });
    if (!same) throw new Error('Pending identity not found');
    const mismatched = await api.replayPendingFinancialOperation(
      'group:owner',
      same.kind,
      { name: 'different' },
      same.id,
      () => {
        sent = true;
        return { data: false, error: null };
      },
      same.key
    );
    let replayedId = '';
    const replayed = await api.replayPendingFinancialOperation(
      'group:owner',
      same.kind,
      { name: 'confirmed-private-data' },
      same.id,
      (id: string) => {
        replayedId = id;
        return { data: true, error: null };
      },
      same.key
    );
    const settled = await api.findPendingFinancialSlot('group:owner', 'account:1');
    return { same, otherScope, blocked, sent, records, mismatched, replayed, replayedId, settled };
  });
  expect(restored.same?.id).toBe(first);
  expect(restored.blocked).toBe(first);
  expect(restored.sent).toBe(false);
  expect(restored.mismatched.errorCode).toBe('RECOVERY_PAYLOAD_MISMATCH');
  expect(restored.replayed.data).toBe(true);
  expect(restored.replayedId).toBe(first);
  expect(restored.settled).toBeUndefined();
  expect(restored.otherScope).toBeUndefined();
  expect(JSON.stringify(restored.records)).not.toContain('confirmed-private-data');
});
