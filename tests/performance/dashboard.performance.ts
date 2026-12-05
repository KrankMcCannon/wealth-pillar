import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { devices, expect, test, type Page } from '@playwright/test';
import { authFile, e2eBaseURL, readFixture, requireE2EEnvironment } from '../e2e-environment';

const origin = new URL(e2eBaseURL).origin;
const mobile = devices['Pixel 5'];
const modes = ['fresh-context', 'same-context-reload', 'hydrated-link'] as const;
type Mode = (typeof modes)[number];
type Route = {
  label: string;
  path: string;
  ready: Readonly<{ selector: string; textPattern: string }>;
  viaMainNav?: boolean;
};
type Sample = {
  contentMs: number;
  documentResponseStartMs: number | null;
};

function samplesFromEnvironment() {
  const count = Number(process.env.WP_BROWSER_BASELINE_SAMPLES ?? '5');
  if (!Number.isInteger(count) || count < 1 || count > 20)
    throw new Error('WP_BROWSER_BASELINE_SAMPLES must be an integer from 1 to 20');
  return count;
}

function percentile(values: number[], p: number) {
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.ceil(p * ordered.length) - 1]!;
}

function requireLocal(URLValue: string) {
  if (new URL(URLValue, origin).origin !== origin) {
    throw new Error('Browser baseline attempted navigation outside localhost');
  }
}

async function measure(page: Page, route: Route, mode: Mode): Promise<Sample> {
  const target = new URL(route.path, origin);
  requireLocal(target.href);
  let linkClock: number | undefined;
  let previousOrigin: number | undefined;
  if (mode === 'hydrated-link') {
    // The persistent client header is set after hydration; before that, an anchor
    // can perform a real document navigation rather than an App Router handoff.
    await page.goto('/it/home');
    await expect(page.getByRole('banner').getByRole('heading', { level: 1 })).toBeVisible();
    const link = page
      .getByRole('navigation', { name: 'Navigazione principale' })
      .getByRole('link')
      .and(page.locator(`a[href=${JSON.stringify(target.pathname)}]`));
    const targetHref = await link.getAttribute('href');
    if (!targetHref || new URL(targetHref, origin).pathname !== target.pathname)
      throw new Error('Browser baseline link no longer points to its expected route');
    requireLocal(targetHref);
    await link.evaluate((element) => {
      element.addEventListener('click', () => performance.mark('wp-browser-baseline-click'), {
        capture: true,
        once: true,
      });
    });
    previousOrigin = await page.evaluate(() => performance.timeOrigin);
    await link.click();
  } else if (mode === 'same-context-reload') {
    await page.reload({ waitUntil: 'commit' });
  } else {
    await page.goto(target.href, { waitUntil: 'commit' });
  }

  await page.waitForURL(target.href);
  requireLocal(page.url());
  // Assertions retry with backoff and can quantize the sample into large
  // buckets. Observe actual visible ledger text on the browser paint clock.
  const visible = await page.waitForFunction(
    ({ selector, textPattern }) => {
      const pattern = new RegExp(textPattern);
      return Array.from(document.querySelectorAll(selector)).some(
        (element) =>
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === 'visible' &&
          pattern.test(element.textContent ?? '')
      );
    },
    route.ready,
    { polling: 'raf', timeout: 10_000 }
  );
  await visible.dispose();
  // Measure on a paint frame after the content wait, not when the app shell
  // or a loading fallback alone first arrives.
  const timings = await page.evaluate(
    () =>
      new Promise<{
        contentAt: number;
        originAt: number;
        clickAt: number | undefined;
        responseStart: number | null;
      }>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame((contentAt) => {
            const [entry] = performance.getEntriesByType('navigation');
            resolve({
              contentAt,
              originAt: performance.timeOrigin,
              clickAt: performance.getEntriesByName('wp-browser-baseline-click', 'mark').at(-1)
                ?.startTime,
              responseStart:
                entry instanceof PerformanceNavigationTiming ? entry.responseStart : null,
            });
          })
        )
      )
  );
  if (mode === 'hydrated-link') {
    if (timings.originAt !== previousOrigin || timings.clickAt === undefined)
      throw new Error('Expected hydrated link transition but observed a new document or no tap');
    linkClock = timings.clickAt;
  }
  const elapsed = timings.contentAt - (linkClock ?? 0);
  if (!Number.isFinite(elapsed) || elapsed <= 0)
    throw new Error('Browser baseline did not record a valid content duration');
  return {
    contentMs: Math.round(elapsed),
    documentResponseStartMs:
      mode === 'hydrated-link' || !timings.responseStart ? null : Math.round(timings.responseStart),
  };
}

test('captures an authenticated synthetic mobile navigation baseline', async ({
  browser,
}, testInfo) => {
  requireE2EEnvironment();
  const count = samplesFromEnvironment();
  test.setTimeout(180_000 + count * 100_000);
  const fixture = readFixture();
  const routes: Route[] = [
    {
      label: 'home',
      path: '/it/home',
      ready: {
        selector: 'section[aria-labelledby="home-spendable-heading"]',
        textPattern: '[0-9].*€',
      },
    },
    {
      label: 'reports',
      path: '/it/reports',
      viaMainNav: true,
      ready: {
        selector: 'section[aria-labelledby="reports-hero-heading"]',
        textPattern: '[0-9].*€',
      },
    },
    {
      label: 'transactions',
      path: '/it/transactions',
      viaMainNav: true,
      ready: { selector: '#main-transactions', textPattern: 'E2E Seed' },
    },
    {
      label: 'budgets',
      path: '/it/budgets',
      viaMainNav: true,
      ready: { selector: 'a[href^="/it/budgets/"]', textPattern: 'E2E Food Budget' },
    },
    {
      label: 'accounts',
      path: '/it/accounts',
      viaMainNav: true,
      ready: { selector: '#main-accounts', textPattern: 'E2E Account' },
    },
    {
      label: 'account-detail',
      path: `/it/accounts/${encodeURIComponent(fixture.accountId)}`,
      ready: { selector: '#main-account-detail', textPattern: 'E2E Seed' },
    },
  ];

  const results: { route: string; mode: Mode; samples: Sample[] }[] = [];
  for (const route of routes) {
    const direct: Sample[] = [];
    const reload: Sample[] = [];
    const links: Sample[] = [];
    for (let iteration = 0; iteration < count; iteration++) {
      const context = await browser.newContext({ ...mobile, storageState: authFile });
      const page = await context.newPage();
      try {
        let outsideLocalhost = false;
        page.on('framenavigated', (frame) => {
          if (frame === page.mainFrame() && !frame.url().startsWith(`${origin}/`))
            outsideLocalhost = true;
        });
        await setupClerkTestingToken({ page });
        direct.push(await measure(page, route, 'fresh-context'));
        reload.push(await measure(page, route, 'same-context-reload'));
        if (route.viaMainNav) links.push(await measure(page, route, 'hydrated-link'));
        if (outsideLocalhost) throw new Error('Browser baseline left the local measured origin');
      } finally {
        // Clerk intercepts FAPI with a route. Closing it mid-flight causes
        // SDK retries to log transient development-auth URL parameters.
        try {
          if (!page.isClosed()) await page.unrouteAll({ behavior: 'wait' });
        } finally {
          await context.close();
        }
      }
    }
    const groups = [direct, reload, links];
    modes.forEach((mode, index) => {
      const group = groups[index]!;
      if (group.length > 0) results.push({ route: route.label, mode, samples: group });
    });
  }

  const report = {
    version: 2,
    environment: 'synthetic local PostgreSQL and Clerk development user',
    cache:
      'Fresh-context resets browser storage except seeded auth; Next.js and PostgreSQL caches are shared. Clerk request interception disables the browser HTTP cache.',
    fixture: 'single-member household with the browser E2E seed',
    browser: { name: 'chromium', version: browser.version(), profile: 'Pixel 5 emulation' },
    host: { platform: process.platform, architecture: process.arch, node: process.version },
    network: 'unthrottled loopback; not mobile field data',
    timing:
      'From document navigation start or a hydrated link click to two animation frames after a paint-frame observer sees the expected visible data.',
    results: results.map(({ route, mode, samples }) => {
      const durations = samples.map(({ contentMs }) => contentMs);
      return {
        route,
        mode,
        samples,
        contentMs: {
          p50: percentile(durations, 0.5),
          min: Math.min(...durations),
          max: Math.max(...durations),
        },
      };
    }),
  };
  const path = testInfo.outputPath('browser-baseline.json');
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(report, null, 2) + '\n');
  await testInfo.attach('browser baseline', { path, contentType: 'application/json' });
  process.stdout.write(
    `Browser baseline: ${results.length} route/mode groups; ${count} observations each.\n`
  );
});
