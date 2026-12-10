import AxeBuilder from '@axe-core/playwright';
import { setupClerkTestingToken } from '@clerk/testing/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { fixtureDatabase } from './e2e-database';
import { readFixture } from './e2e-environment';

const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());

async function expectReflow(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
}

test('opens Accounts from the keyboard and restores focus after editing', async ({
  page,
  browserName,
}) => {
  const { accountId } = readFixture();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 850 });
  await page.goto('/it/home');
  await expect(page.getByRole('banner').getByRole('heading', { level: 1 })).toBeVisible();
  // WebKit's default keyboard navigation uses Option-Tab to include links.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  const skip = page.getByRole('link', { name: 'Vai al contenuto' });
  await expect(skip).toBeFocused();
  expect(await skip.evaluate((node) => getComputedStyle(node).outlineStyle)).toBe('solid');
  await page.keyboard.press('Enter');
  await expect(page.locator('#content-start')).toBeFocused();

  const scope = page.getByRole('radiogroup', { name: 'Prospettiva', exact: true });
  const firstPerson = scope.getByRole('radio').first();
  const lastPerson = scope.getByRole('radio').last();
  await expect(scope.getByRole('radio')).toHaveCount(3);
  await expect(firstPerson).toHaveAttribute('aria-checked', 'true');
  await expect(firstPerson).toHaveCSS('box-shadow', 'none');
  // Force horizontal overflow independently of member names and test viewport.
  await scope.evaluate((node) => ((node as HTMLElement).style.maxWidth = '11rem'));
  await expect.poll(() => scope.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  await firstPerson.press('End');
  await expect(lastPerson).toBeFocused();
  await expect(lastPerson).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => new URL(page.url()).searchParams.get('user')).not.toBeNull();
  await expect(lastPerson).toHaveCSS('outline-style', 'solid');
  await expect(lastPerson).toHaveCSS('outline-offset', '-2px');
  await expect(lastPerson).toHaveCSS('box-shadow', 'none');
  await expect.poll(() => scope.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  await lastPerson.press('Home');
  await expect(firstPerson).toBeFocused();
  await expect(firstPerson).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => new URL(page.url()).searchParams.get('user')).toBeNull();

  const nav = page.getByRole('navigation', { name: 'Navigazione principale' });
  await expect(nav.getByRole('link')).toHaveText([
    'Home',
    'Movimenti',
    'Budget',
    'Conti',
    'Rapporti',
  ]);
  const accounts = nav.getByRole('link', { name: 'Conti' });
  await accounts.focus();
  await expect(accounts).toBeFocused();
  await accounts.press('Enter');
  await expect(page).toHaveURL(/\/it\/accounts\/?$/);
  await expect(accounts).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByRole('region', { name: 'Conti quotidiani' }).getByTestId(`account-card-${accountId}`)
  ).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Risparmi e riserve' })
      .getByRole('link', { name: /E2E Viaggio/ })
  ).toHaveAttribute('href', /\/it\/accounts\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('link', { name: 'Vai agli investimenti' })).toHaveAttribute(
    'href',
    '/it/investments'
  );

  const account = page.getByRole('link', { name: /Apri conto E2E Account/ });
  await account.focus();
  await expect(account).toBeFocused();
  await account.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/it/accounts/${accountId}/?$`));
  await expect(accounts).toHaveAttribute('aria-current', 'location');
  const trigger = page.getByRole('button', { name: 'Modifica conto' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Modifica conto' });
  await expect(drawer).toBeVisible();
  await expect(drawer).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(drawer.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expectReflow(page, 320);
});

test('audits dashboard surfaces at phone, enlarged text and tablet widths', async ({ page }) => {
  test.setTimeout(60_000);
  const { accountId, userId, groupId } = readFixture();
  const db = fixtureDatabase();
  const [budget] = await db<
    { id: string }[]
  >`select id from budgets where user_id = ${userId} limit 1`;
  const [period] = await db<
    { id: string }[]
  >`select id from budget_periods where user_id = ${userId} and not is_active limit 1`;
  const [category] = await db<
    { id: string }[]
  >`select id from categories where group_id = ${groupId} and key = 'e2e_food' limit 1`;
  await db.end();
  const dates = `startDate=${day}&endDate=${day}`;
  const routes = [
    '/home',
    '/transactions',
    '/transactions?tab=Recurrent',
    '/transactions/people',
    '/accounts',
    `/accounts/${accountId}`,
    '/budgets',
    '/budgets/history',
    `/budgets/${budget!.id}`,
    '/reports',
    `/reports/periods/${period!.id}`,
    `/reports/contributions?category=${category!.id}&${dates}`,
    `/reports/reserve-contributions?${dates}`,
    '/investments',
    '/investments?tab=sandbox',
    '/settings',
  ];
  for (const [i, route] of routes.entries()) {
    await test.step(route.split('?')[0]!, async () => {
      const language = i % 2 === 0 ? 'it' : 'en';
      await page.emulateMedia({ colorScheme: i % 2 === 0 ? 'dark' : 'light' });
      await page.setViewportSize({ width: 320, height: 900 });
      const response = await page.goto(`/${language}${route}`);
      expect(response?.ok()).toBe(true);
      await expect(page.getByRole('banner').getByRole('heading', { level: 1 })).toBeVisible();
      if (route === '/transactions') {
        await expect(
          page.getByRole('banner').getByRole('heading', { name: 'Activity' })
        ).toBeVisible();
        await expect(
          page
            .getByRole('navigation', { name: 'Primary navigation' })
            .getByRole('link', { name: 'Activity' })
        ).toHaveAttribute('aria-current', 'page');
      }
      const main = page.getByRole('main');
      await expect(main).toHaveCount(1);
      await expect(main).toBeVisible();
      await expect(main).not.toContainText(/Qualcosa è andato storto|Something went wrong/);
      expect(
        await main.locator('button, a[href], summary, [role=combobox]').evaluateAll((controls) =>
          controls
            .filter((node) => node.getClientRects().length > 0)
            .filter(
              (node) =>
                !node.getAttribute('aria-label') &&
                !node.getAttribute('aria-labelledby') &&
                !node.getAttribute('title') &&
                !node.textContent?.trim() &&
                !node.querySelector('img[alt]:not([alt=""])')
            )
            .map((node) => node.outerHTML.slice(0, 100))
        )
      ).toEqual([]);
      if (route.includes('tab=sandbox')) {
        await main
          .getByRole('textbox', {
            name: /^(Assumed annual return|Rendimento annuo ipotizzato)/,
          })
          .fill('5');
        const data = main.locator('summary').filter({ hasText: /Chart data|Dati del grafico/ });
        await data.focus();
        await page.keyboard.press('Enter');
        await expect(main.getByRole('table')).toBeVisible();
      }
      await expectReflow(page, 320);
      await expectReflow(page, 390);
      await expectReflow(page, 768);
      await expectReflow(page, 820);
      await expectReflow(page, 1024);
      const zoom = await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
      await expectReflow(page, 640);
      await zoom.evaluate((node) => node.parentNode?.removeChild(node));
    });
  }
});

test('keeps sign-in and sign-up accessible before authentication', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 900 },
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  try {
    await setupClerkTestingToken({ page });
    for (const [locale, route, label] of [
      ['it', 'sign-in', 'Vai al contenuto'],
      ['en', 'sign-up', 'Skip to content'],
    ] as const) {
      await page.goto(`/${locale}/${route}`);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('link', { name: label })).toHaveAttribute(
        'href',
        '#content-start'
      );
      // Clerk test instances can be OAuth-only or offer identifier/password fields.
      const main = page.getByRole('main');
      const field = main.getByRole('textbox');
      const oauth = main.getByRole('button', { name: /(?:Apple|GitHub|Google|Microsoft)/i });
      await expect(field.or(oauth).first()).toBeVisible();
      await expect(main.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expectReflow(page, 320);
    }
  } finally {
    await context.close();
  }
});

// Axe can only assess the rendered state. Keep keyboard, focus and reflow coverage above.
const wcagAaTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

test('checks WCAG A and AA regressions in Home, new transaction and Reports', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  const unexpected: Record<string, string[]> = {};

  async function check(state: string) {
    await test.step(`Run axe on ${state}`, async () => {
      const result = await new AxeBuilder({ page }).withTags(wcagAaTags).analyze();
      expect(result.passes.length, 'axe should run applicable WCAG rules').toBeGreaterThan(0);
      const fingerprints = result.violations
        .flatMap(({ id, nodes }) => nodes.map(({ target }) => `${id} ${JSON.stringify(target)}`))
        .sort();
      if (fingerprints.length) unexpected[state] = fingerprints;
    });
  }

  const { userId } = readFixture();
  await page.goto(`/it/home?user=${userId}`);
  const main = page.getByRole('main');
  const recent = main.getByRole('region', { name: 'Ultimi movimenti' });
  await expect(recent.getByRole('button', { name: /E2E Seed/ }).first()).toBeVisible();
  await expect(main.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(main.getByText('Dati temporaneamente non disponibili.')).toHaveCount(0);
  await check('Home · phone');

  await page.goto('/it/transactions');
  await page.locator('[data-testid="transactions-fab-add"]:visible').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Descrizione', { exact: true })).toBeVisible();
  await check('New transaction · phone');
  await dialog.getByRole('combobox', { name: 'Categoria', exact: true }).click();
  await expect(dialog.getByRole('searchbox', { name: 'Cerca per nome' })).toBeVisible();
  await check('Transaction category picker · phone');

  await page.goto('/it/reports');
  const topCategories = page.getByRole('region', { name: 'Dove spendi di più' });
  await expect(topCategories.getByRole('link', { name: /E2E Food/ })).toBeVisible();
  await check('Reports · phone');
  await page.setViewportSize({ width: 820, height: 1024 });
  await check('Reports · tablet');

  // Initial measurements found zero violations; no rule or target is suppressed.
  expect(unexpected, 'Automated accessibility violations (rule and DOM target)').toEqual({});
});
