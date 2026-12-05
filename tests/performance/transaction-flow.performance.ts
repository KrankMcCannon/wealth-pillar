import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { devices, expect, test, type Locator, type Page, type Response } from '@playwright/test';
import { authFile, e2eBaseURL, requireE2EEnvironment } from '../e2e-environment';

const origin = new URL(e2eBaseURL).origin;
const mobile = devices['Pixel 5'];
const profiles = [
  { label: 'loopback', throttle: null },
  {
    label: 'mobile-simulated',
    throttle: { rttMs: 100, downBps: 2_000_000, upBps: 750_000, cpu: 4 },
  },
] as const;
type NetworkMetrics = Awaited<ReturnType<typeof network>>;
type Sample = {
  ledgerMs: number;
  loadNetwork: NetworkMetrics;
  firstOpenMs: number;
  firstOpenJsRequests: number;
  firstOpenJsTransferBytes: number;
  reopenMs: number;
  saveMs: number;
  registryMs: number | null;
  saveNetwork: NetworkMetrics;
};
type FailureStage = 'home' | 'navigate' | 'open' | 'reopen' | 'submit' | 'persist';
const tapMark = 'wp.perf.tap';
const field = '[role="dialog"] input[placeholder="0,00"]';
const rows = '#main-transactions [data-testid^="transaction-row-"]';

async function tap(locator: Locator) {
  await locator.evaluate((el, name) => {
    el.addEventListener(
      'click',
      () => {
        performance.clearMarks(name);
        performance.mark(name);
      },
      { capture: true, once: true }
    );
  }, tapMark);
  await locator.click();
}

async function visibleAfterTap(page: Page, selector: string, hidden = false) {
  const handle = await page.waitForFunction(
    ({ selector, hidden, tapMark }) => {
      const tap = performance.getEntriesByName(tapMark, 'mark').at(-1);
      const visible = Array.from(document.querySelectorAll(selector)).some(
        (el) =>
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility === 'visible' &&
          !el.matches(':disabled')
      );
      if (!tap || visible === hidden) return false;
      const now = performance.now();
      const scripts = performance
        .getEntriesByType('resource')
        .filter(
          (entry): entry is PerformanceResourceTiming =>
            entry instanceof PerformanceResourceTiming &&
            entry.startTime >= tap.startTime &&
            entry.responseEnd <= now &&
            new URL(entry.name, location.href).origin === location.origin &&
            new URL(entry.name, location.href).pathname.startsWith('/_next/static/') &&
            new URL(entry.name, location.href).pathname.endsWith('.js')
        );
      return {
        durationMs: Math.round(now - tap.startTime),
        clickEpoch: performance.timeOrigin + tap.startTime,
        jsRequests: scripts.length,
        jsTransferBytes: scripts.reduce((total, entry) => total + entry.transferSize, 0),
      };
    },
    { selector, hidden, tapMark },
    { polling: 'raf', timeout: 20_000 }
  );
  const value = await handle.jsonValue();
  if (!value) throw new Error('Missing browser timing');
  return value;
}

async function network(response: Response, clickEpoch: number) {
  const error = await response.finished();
  if (error || !response.ok()) throw new Error('Measured request did not complete successfully');
  const timing = response.request().timing();
  const elapsed = (value: number) => (value < 0 ? null : Math.round(value));
  return {
    clickToRequestMs: timing.startTime < 0 ? null : Math.round(timing.startTime - clickEpoch),
    responseStartMs: elapsed(timing.responseStart),
    responseEndMs: elapsed(timing.responseEnd),
  };
}
function exactPath(response: Response) {
  const url = new URL(response.url());
  return url.origin === origin && url.pathname === '/it/transactions';
}

test('measures first and subsequent transaction drawer use and durable save', async ({
  browser,
}, info) => {
  requireE2EEnvironment();
  const count = Number(process.env.WP_TRANSACTION_PERF_SAMPLES ?? '5');
  if (!Number.isInteger(count) || count < 1 || count > 100)
    throw new Error('WP_TRANSACTION_PERF_SAMPLES must be an integer from 1 to 100');
  test.setTimeout(60_000 + 2 * count * 30_000);
  const groups = [];
  for (const { label, throttle } of profiles) {
    const samples: Sample[] = [];
    let failed = 0;
    const failureStages: Partial<Record<FailureStage, number>> = {};
    for (let sequence = 0; sequence < count; sequence++) {
      const context = await browser.newContext({ ...mobile, storageState: authFile });
      const page = await context.newPage();
      let stage: FailureStage = 'home';
      try {
        await setupClerkTestingToken({ page });
        if (throttle) {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: throttle.rttMs,
            downloadThroughput: throttle.downBps / 8,
            uploadThroughput: throttle.upBps / 8,
          });
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle.cpu });
        }
        await page.goto('/it/home');
        await expect(page.getByRole('banner').getByRole('heading', { level: 1 })).toBeVisible();
        stage = 'navigate';
        const nav = page
          .getByRole('navigation', { name: 'Navigazione principale' })
          .locator('a[href="/it/transactions"]');
        const [rsc] = await Promise.all([
          page.waitForResponse(
            (response) =>
              exactPath(response) &&
              response.request().method() === 'GET' &&
              response.request().headers().rsc === '1',
            { timeout: 20_000 }
          ),
          tap(nav),
        ]);
        const ledger = await visibleAfterTap(page, rows);
        const loadNetwork = await network(rsc, ledger.clickEpoch);
        const add = page.locator('[data-testid="transactions-fab-add"]:visible');
        const dialog = page.getByRole('dialog');
        stage = 'open';
        await tap(add);
        const open = await visibleAfterTap(page, field);
        await dialog.getByRole('button', { name: 'Annulla', exact: true }).click();
        await expect(dialog).toBeHidden();
        stage = 'reopen';
        await tap(add);
        const reopen = await visibleAfterTap(page, field);
        const description = 'Synthetic performance ' + randomUUID();
        await dialog.getByLabel('Descrizione', { exact: true }).fill(description);
        await dialog.locator('input[placeholder="0,00"]').fill('10');
        await dialog.getByRole('combobox', { name: 'Categoria', exact: true }).click();
        await dialog.getByRole('searchbox', { name: 'Cerca per nome' }).fill('food');
        await dialog.getByRole('option', { name: 'E2E Food', exact: true }).click();
        stage = 'submit';
        await page.evaluate(() => performance.mark('wp.perf.capture'));
        const [action] = await Promise.all([
          page.waitForResponse(
            (response) =>
              exactPath(response) &&
              response.request().method() === 'POST' &&
              Boolean(response.request().headers()['next-action']),
            { timeout: 20_000 }
          ),
          tap(dialog.getByRole('button', { name: 'Crea transazione', exact: true })),
        ]);
        const saved = await visibleAfterTap(page, '[role="dialog"]', true);
        const saveNetwork = await network(action, saved.clickEpoch);
        const registryMs = await page.evaluate(() => {
          const record = performance.getEntriesByName('wp.perf.registry-acquire', 'measure').at(-1);
          return record ? Math.round(record.duration * 10) / 10 : null;
        });
        expect(registryMs).not.toBeNull();
        stage = 'persist';
        await page.goto('/it/transactions?' + new URLSearchParams({ q: description }));
        await expect(page.locator(rows).filter({ hasText: description })).toHaveCount(1);
        samples.push({
          ledgerMs: ledger.durationMs,
          loadNetwork,
          firstOpenMs: open.durationMs,
          firstOpenJsRequests: open.jsRequests,
          firstOpenJsTransferBytes: open.jsTransferBytes,
          reopenMs: reopen.durationMs,
          saveMs: saved.durationMs,
          registryMs,
          saveNetwork,
        });
      } catch {
        failed++;
        failureStages[stage] = (failureStages[stage] ?? 0) + 1;
      } finally {
        try {
          if (!page.isClosed()) await page.unrouteAll({ behavior: 'wait' });
        } finally {
          await context.close();
        }
      }
    }
    const summary = Object.fromEntries(
      (['ledgerMs', 'firstOpenMs', 'reopenMs', 'saveMs'] as const).map((metric) => {
        const ordered = samples.map((sample) => sample[metric]).sort((a, b) => a - b);
        const percentile = (fraction: number) =>
          ordered[Math.ceil(ordered.length * fraction) - 1] ?? null;
        return [
          metric,
          {
            p50: percentile(0.5),
            p75: ordered.length >= 30 ? percentile(0.75) : null,
            p95: ordered.length >= 100 ? percentile(0.95) : null,
            max: ordered.at(-1) ?? null,
          },
        ];
      })
    );
    groups.push({ label, throttle, attempted: count, failed, failureStages, samples, summary });
  }
  const path = info.outputPath('transaction-flow.json');
  await mkdir(dirname(path), { recursive: true });
  await writeFile(
    path,
    JSON.stringify(
      {
        version: 1,
        browser: browser.version(),
        profile: 'Pixel 5 emulation',
        cache:
          'Fresh context per sample; shared warmed server and database; Clerk interception disables browser HTTP cache.',
        save: 'Click to drawer dismissal; exactly one matching database-backed row checked on a fresh document.',
        groups,
      },
      null,
      2
    ) + '\n'
  );
  expect(groups.map(({ failed }) => failed)).toEqual([0, 0]);
});
