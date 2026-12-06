import { test, expect } from './fixtures';
import { readFixture } from './e2e-environment';

test('switches investment tabs and updates their selected state and URL', async ({ page }) => {
  await page.goto('/it/investments');
  const sandbox = page.getByRole('tab', { name: 'Simulatore', exact: true });
  await sandbox.click();
  await expect(page).toHaveURL(/tab=sandbox/);
  await expect(sandbox).toHaveAttribute('aria-selected', 'true');
  const personal = page.getByRole('tab', { name: 'Portafoglio', exact: true });
  await personal.click();
  await expect(personal).toHaveAttribute('aria-selected', 'true');
  await expect(sandbox).toHaveAttribute('aria-selected', 'false');
});

test('shows the empty holdings state and opens the investment modal', async ({ page }) => {
  await page.goto('/it/investments');
  await expect(
    page.getByRole('heading', { name: 'Le tue partecipazioni', exact: true })
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Ancora nessuna posizione');
  await page.getByRole('button', { name: 'Nuovo investimento', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(/modal=investment/);
});

test('opens dedicated investment analysis and returns to the same perspective', async ({
  page,
}) => {
  const { userId } = readFixture();
  const origin = `/accounts?user=${userId}`;
  const query = new URLSearchParams({ user: userId, index: 'IVV', from: origin });
  const overviewPath = `/it/investments?${query}`;
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(overviewPath);
  const overview = page.locator('#main-investments:visible');
  await expect(overview.getByRole('heading', { name: 'Le tue partecipazioni' })).toBeVisible();
  await expect(overview.getByRole('region', { name: 'Andamento storico' })).toHaveCount(0);
  await overview.getByRole('link', { name: 'Analisi del portafoglio' }).click();
  await expect(page).toHaveURL(/\/it\/investments\/analysis\?/);
  const analysis = page.locator('#main-investments-analysis:visible');
  await expect(analysis).toBeVisible();
  await expect(
    page.getByRole('banner').getByRole('heading', { name: 'Analisi investimenti', level: 1 })
  ).toBeVisible();
  const params = new URL(page.url()).searchParams;
  expect(params.get('user')).toBe(userId);
  expect(params.get('index')).toBe('IVV');
  expect(params.get('from')).toBe(origin);
  await expect(analysis.getByRole('region', { name: 'Andamento storico' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expect(overview).toHaveCount(0);
  const back = page.getByRole('banner').getByRole('link', { name: 'Torna indietro' });
  await expect(back).toHaveAttribute('href', overviewPath);
  await back.click();
  await expect(page).toHaveURL(new URL(overviewPath, page.url()).toString());
  await expect(overview).toBeVisible();
  await expect(back).toHaveAttribute('href', `/it${origin}`);
});
