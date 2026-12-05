import { test, expect } from './fixtures';

test('accepts a decimal amount and preserves the draft across touch steps', async ({ page }) => {
  await page.goto('/it/transactions');
  const fab = page.locator('[data-testid="transactions-fab-add"]:visible');
  await fab.tap();
  const dialog = page.getByRole('dialog');
  const amount = dialog.getByLabel('Importo', { exact: true });
  const description = dialog.getByLabel('Descrizione', { exact: true });
  await expect(amount).toHaveAttribute('inputmode', 'decimal');
  await amount.tap();
  await amount.fill('12,34');
  await description.tap();
  await description.fill('Bozza touch sintetica');
  await expect(amount).toHaveValue('12.34');

  const category = dialog.getByRole('combobox', { name: 'Categoria', exact: true });
  await category.tap();
  const search = dialog.getByRole('searchbox', { name: 'Cerca per nome' });
  await search.fill('food');
  await dialog.getByRole('option', { name: 'E2E Food', exact: true }).tap();
  await expect(category).toContainText('E2E Food');
  await expect(amount).toHaveValue('12.34');
  await expect(description).toHaveValue('Bozza touch sintetica');

  await dialog.getByRole('button', { name: 'Annulla', exact: true }).tap();
  await expect(dialog.getByRole('button', { name: 'Continua a modificare' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Scarta modifiche' }).tap();
  await expect(dialog).toBeHidden();
  await expect(fab).toBeFocused();
});

test('keeps report actions reachable with larger text in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('wp-theme', 'dark'));
  await page.goto('/en/reports');
  await expect(page.locator('html')).toHaveClass(/dark/);
  const main = page.getByRole('main');
  const calendar = main.getByRole('link', { name: 'Compare spending by date' });
  const cycles = main.locator('#budget-periods');
  await expect(cycles.locator('summary')).toHaveText('Budget cycles');
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await calendar.tap();
  await expect(page).toHaveURL(/#reports-spending-comparison$/);
  await cycles.locator('summary').tap();
  await expect(cycles).toHaveAttribute('open', '');
  const cycleDescription = cycles.getByText(/lists cycles that overlap the report dates/i);
  await expect(cycleDescription).toBeVisible();
});
