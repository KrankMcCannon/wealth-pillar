import { randomUUID } from 'node:crypto';
import { test, expect } from './fixtures';
import { fixtureDatabase } from './e2e-database';
import { readFixture } from './e2e-environment';

const mobileViewport = { width: 375, height: 812 };

test.describe('entity modals (mobile)', () => {
  test.use({ viewport: mobileViewport });

  test('transaction-create opens drawer with modal amount field', async ({ page }) => {
    await page.goto('/it/transactions');

    const fab = page.getByTestId('transactions-fab-add');
    await expect(fab).toBeVisible();

    await fab.click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByRole('heading', { name: 'Nuova transazione', exact: true })
    ).toBeVisible();
    await expect(page.locator('input[placeholder="0,00"]').first()).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: /Tipo|Type/i })).toBeVisible();
    await expect(page.getByRole('radio', { name: /Uscita|Expense/i })).toBeChecked();
    await expect(page.getByRole('button', { name: /annulla|cancel/i })).toBeVisible();
  });

  test('budget-create opens drawer with modal fields', async ({ page }) => {
    await page.goto('/it/budgets');

    const fab = page.getByRole('button', { name: /aggiungi budget|add budget/i });
    await expect(fab).toBeVisible();

    await fab.click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('heading', { name: 'Nuovo budget', exact: true })).toBeVisible();
    await expect(page.locator('input[placeholder="0,00"]').first()).toBeVisible();
  });

  test('budget-close-period opens drawer from budgets page', async ({ page }) => {
    await page.goto('/it/budgets');

    await page.getByRole('button', { name: /azioni del periodo|period actions/i }).click();
    await page.getByRole('menuitem', { name: /nuovo periodo|new period/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('[data-vaul-drawer]')).toBeVisible();
  });

  test('budget-edit-closing-date opens drawer when latest closed period exists', async ({
    page,
  }) => {
    await page.goto('/it/budgets');

    const periodActions = page.getByRole('button', { name: /azioni del periodo|period actions/i });
    await expect(periodActions).toBeVisible();

    await periodActions.click();
    const editClosingDateItem = page.getByRole('menuitem', {
      name: /modifica ultima chiusura|adjust last closing date/i,
    });
    await expect(editClosingDateItem).toBeVisible({ timeout: 5000 });
    await editClosingDateItem.click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('[data-vaul-drawer]')).toBeVisible();
  });

  test('transaction-create drawer exposes drag handle', async ({ page }) => {
    await page.goto('/it/transactions');

    const fab = page.getByTestId('transactions-fab-add');
    await expect(fab).toBeVisible();

    await fab.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(page.locator('[data-vaul-drawer]')).toBeVisible();
  });
});

test.describe('settings modals (mobile)', () => {
  test.use({ viewport: mobileViewport });

  test('deep-link opens profile settings drawer with dual footer', async ({ page }) => {
    await page.goto('/it/settings?modal=settings:profile');
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /annulla|cancel/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /salva|save/i })).toBeVisible();
  });
});

test('loads category usage on demand and keeps a used category protected', async ({ page }) => {
  await page.goto('/it/settings');
  await page.getByRole('link', { name: /Gestisci categorie/ }).click();
  await expect(page).toHaveURL(/\/it\/settings\/categories$/);
  const catalog = page.locator('#main-settings-categories');
  const used = catalog.getByRole('button', { name: /E2E Food/ });
  await expect(used).toContainText('In uso');
  await used.click();
  const editor = page.getByRole('dialog', { name: 'Modifica categoria', exact: true });
  await expect(editor).toBeVisible();
  await expect(editor.getByText('Verifica dell’utilizzo della categoria…')).toBeHidden();
  await expect(editor.getByText(/Non posso verificare/)).toHaveCount(0);
  await expect(editor.getByTestId('category-form-delete')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await expect(used).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Categorie', level: 1 })).toBeVisible();
  await page.getByRole('banner').getByRole('link', { name: 'Torna indietro' }).click();
  await expect(page).toHaveURL(/\/it\/settings$/);
});

test('ignores retired bank notification links and leaves settings usable', async ({ page }) => {
  await page.goto('/it/settings?modal=settings:notifications');
  // The route heading is set by the mounted Settings screen, not its skeleton.
  await expect(
    page.getByRole('banner').getByRole('heading', { name: 'Impostazioni', level: 1 })
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Importa dalle notifiche/ })).toHaveCount(0);
  await page.getByRole('link', { name: /Gestisci categorie/ }).click();
  await expect(page).toHaveURL(/\/it\/settings\/categories$/);
  await expect(page.locator('#main-settings-categories')).toBeVisible();

  await page.goto('/it/settings?modal=settings:categories');
  await expect(page.getByRole('dialog', { name: 'Categorie', exact: true })).toBeVisible();

  const retiredPath = '/api/integrations/bank-notifications';
  const post = await page.request.post(retiredPath, { data: { eventId: 'retired-route-smoke' } });
  expect(post.status()).toBe(404);
});

test('registers an invitation without email delivery and lists it after reload', async ({
  page,
}) => {
  const email = `wp-directory-${randomUUID()}@example.test`;
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/it/settings');
  await page.getByRole('link', { name: 'Inviti al gruppo', exact: true }).click();
  await expect(page).toHaveURL(/\/it\/settings\/invitations$/);
  const main = page.getByRole('main').and(page.locator('#main-settings-invitations'));
  // Ignore retained, hidden route markup, but fail if two notices are actually visible.
  const notice = main
    .getByText('Nessuna email viene inviata.', { exact: false })
    .filter({ visible: true });
  await expect(notice).toHaveCount(1);
  await expect(notice).toBeVisible();
  const opener = main.getByRole('button', { name: 'Crea invito', exact: true });
  await expect(opener).toBeEnabled();
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Invita membro' });
  await dialog.getByRole('textbox', { name: 'Email' }).fill(email);
  await dialog.getByRole('button', { name: 'Crea invito', exact: true }).click();
  await expect(dialog).toBeHidden();

  const pending = main.getByRole('region', { name: 'In attesa' });
  const entry = pending.getByRole('listitem').filter({ hasText: email });
  await expect(pending).not.toHaveAttribute('aria-busy', 'true');
  await expect(entry).toHaveCount(1);
  await expect(entry).toBeVisible();

  // Assert one actual registration independently of React's streamed render.
  const { groupId } = readFixture();
  const db = fixtureDatabase();
  try {
    const rows = await db`select status from group_invitations
      where group_id = ${groupId} and email = ${email}`;
    expect(rows).toEqual([{ status: 'pending' }]);
  } finally {
    await db.end();
  }

  await page.reload();
  await expect(entry).toHaveCount(1);
  await expect(entry).toBeVisible();
  // A well-formed but unknown cursor does not fall back to the first page.
  await page.goto(`/it/settings/invitations?before=${randomUUID()}`);
  // Query the live accessibility tree rather than hidden streaming markup.
  const empty = pending.getByRole('status');
  await expect(empty).toHaveCount(1);
  await expect(empty).toHaveText('Nessun altro invito in attesa.');
  await expect(entry).toHaveCount(0);
  const newest = main.getByRole('link', { name: 'Inviti più recenti' });
  await expect(newest).toHaveCount(1);
  await newest.click();
  await expect(entry).toHaveCount(1);
  await expect(entry).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
