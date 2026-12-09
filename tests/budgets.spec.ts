import { randomUUID } from 'node:crypto';
import { test, expect } from './fixtures';
import { fixtureDatabase } from './e2e-database';
import { readFixture } from './e2e-environment';

test('shows cycle context, exposes its action and links to scoped history', async ({ page }) => {
  await page.goto('/it/budgets');
  await expect(
    page.getByRole('heading', { name: 'Budget di E2E User', exact: true })
  ).toBeAttached();
  await page.getByRole('button', { name: 'Nuovo ciclo', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('E2E User');
  await expect(page.getByRole('dialog')).toContainText('Nuovo inizio');
  await expect(page.getByRole('dialog')).toContainText('Non avviene alcun rinnovo automatico.');
  await expect(page.getByRole('dialog')).toContainText('Ciclo chiuso nello storico');
  await expect(page.getByRole('dialog')).toContainText('date incluse');
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await page.getByRole('link', { name: 'Storico', exact: true }).click();
  await expect(page).toHaveURL(/budgets\/history\?user=/);
  await expect(page.getByRole('heading', { name: 'Cicli chiusi di E2E User' })).toBeVisible();
});
test('explains partial transaction days and shows the included categories', async ({ page }) => {
  await page.goto('/it/budgets');
  await page.getByRole('link', { name: /Apri dettagli budget: E2E Food Budget/ }).click();
  await expect(page.getByRole('heading', { name: 'E2E Food Budget', exact: true })).toBeVisible();
  const preview = page.getByText(/8 di \d+ transazioni/);
  await expect(preview).toBeVisible();
  const total = Number((await preview.innerText()).match(/8 di (\d+)/)?.[1]);
  expect(total).toBeGreaterThanOrEqual(120);
  await expect(page.getByRole('heading', { name: /parziale · totale completo/ })).toBeVisible();
  await page.getByText('Categorie incluse (1)', { exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Cerca categorie incluse' })).toHaveCount(0);
  await expect(page.getByText('E2E Food', { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: `Vedi tutte (${total})`, exact: true }).click();
  await expect(page).toHaveURL(/categories=e2e_food/);
});
test('makes the trend available with keyboard values and a data table', async ({ page }) => {
  await page.goto('/it/budgets');
  await page.getByText('Spesa cumulata', { exact: true }).click();
  const slider = page.getByRole('slider', { name: 'Giorno da consultare' });
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue('0');
  await page.getByText('Dati giornalieri', { exact: true }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Uscite nette cumulative' })).toBeVisible();
});
test('previews the annual allowance before saving', async ({ page }) => {
  await page.goto('/it/budgets');
  await page.getByRole('link', { name: /Apri dettagli budget: E2E Food Budget/ }).click();
  await page.getByRole('button', { name: 'Modifica budget', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Annuale', { exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Obiettivo annuo', exact: true }).fill('1200');
  await expect(dialog).toContainText('100,00');
  await expect(dialog).toContainText('per periodo');
  await dialog.getByRole('button', { name: 'Annulla', exact: true }).click();
});
test('keeps budgets and detail readable at narrow widths, in both themes and with zoom', async ({
  page,
}, testInfo) => {
  for (const locale of ['it', 'en']) {
    await page.addInitScript(
      (theme) => localStorage.setItem('wp-theme', theme),
      locale === 'en' ? 'dark' : 'light'
    );
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${locale}/budgets`);
      await expect(page.locator('[data-testid="budgets-fab-add"]:visible')).toBeVisible();
      await expect(
        page.getByRole('heading', {
          name: locale === 'it' ? 'Budget' : 'Budgets',
          exact: true,
          level: 1,
        })
      ).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`budgets-${locale}-${width}.png`) });
      const card = page
        .getByRole('link', { name: /Apri dettagli budget|Open budget details/i })
        .first();
      await card.click();
      await expect(page.locator('#main-budget-detail:visible')).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    }
  }
  await page.setViewportSize({ width: 640, height: 900 });
  await page.goto('/en/budgets');
  await page.locator('html').evaluate((e) => {
    e.style.zoom = '2';
  });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
});

test('creates a shared-category envelope with a long name and exposes the over-limit state', async ({
  page,
}) => {
  await page.goto('/it/budgets');
  await page.locator('[data-testid="budgets-fab-add"]:visible').click();
  const form = page.getByRole('dialog');
  await form.getByRole('textbox', { name: 'Importo', exact: true }).fill('10');
  await form
    .getByRole('textbox', { name: 'Descrizione', exact: true })
    .fill('Budget per le spese ricorrenti della famiglia con descrizione molto lunga');
  await form.getByRole('combobox', { name: /^Categorie/ }).click();
  const picker = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Categorie', exact: true }) });
  await picker.getByRole('option', { name: /E2E Food E2E Food Budget/ }).click();
  await picker.getByRole('button', { name: 'Chiudi finestra', exact: true }).click();
  await expect(form).toContainText('Categorie condivise con: E2E Food Budget');
  await form.getByRole('button', { name: 'Crea budget', exact: true }).click();
  await expect(form).toBeHidden();
  await page.reload();
  await expect(page.getByText('Limite superato', { exact: true })).toBeVisible();
  const card = page.getByRole('link', { name: /Apri dettagli budget: Budget per le spese/ });
  await expect(card).toHaveAccessibleName(/Superato di/);
});
test('keeps cycle management available after deleting every envelope', async ({ page }) => {
  const db = fixtureDatabase();
  const { groupId } = readFixture();
  const budgetId = randomUUID();
  const periodId = randomUUID();
  let ownerId: string | undefined;
  try {
    const [owner] =
      await db`select id from users where group_id=${groupId} and name='E2E Budget Owner'`;
    ownerId = owner?.id;
    if (!ownerId) throw new Error('Missing isolated budget owner');
    await db`insert into budgets(id,description,amount,type,categories,user_id,group_id)
      values(${budgetId},'E2E Delete Budget',10,'monthly','["e2e_food"]'::jsonb,${ownerId},${groupId})`;
    await db`insert into budget_periods(id,user_id,group_id,start_date,is_active)
      values(${periodId},${ownerId},${groupId},(now() at time zone 'Europe/Rome')::date - 1,true)`;

    // Use the entry point even if the user did not first visit the budgets list.
    await page.goto(`/it/budgets/${budgetId}`);
    const remove = page.getByRole('button', { name: 'Elimina budget', exact: true });
    await remove.click();
    const confirmation = page.getByRole('dialog', { name: 'Eliminare il budget?' });
    await expect(confirmation).toContainText('I movimenti e i cicli già chiusi non cambieranno.');
    await confirmation.getByRole('button', { name: 'Annulla', exact: true }).click();
    await expect(remove).toBeFocused();
    await remove.click();
    await confirmation.getByRole('button', { name: 'Elimina', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/it/budgets\\?user=${ownerId}$`));
    await expect(page.getByRole('link', { name: /Apri dettagli budget:/ })).toHaveCount(0);
    await expect(page.getByText('Nessun budget', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Azioni del periodo' }).click();
    await page.getByRole('menuitem', { name: 'Chiudi ciclo' }).click();
    const close = page.getByRole('dialog', { name: 'Chiudi ciclo' });
    await expect(close).toContainText('Nessun nuovo ciclo verrà avviato.');
    await close.getByRole('button', { name: 'Chiudi ciclo', exact: true }).click();
    await expect(close).toBeHidden();
    await page.reload();
    const activeBudgets = page.locator('#main-budgets:visible').filter({
      has: page.getByRole('heading', { name: 'Budget di E2E Budget Owner', exact: true }),
    });
    await expect(activeBudgets.getByText('Nessun ciclo attivo', { exact: true })).toBeVisible();
    await expect(activeBudgets.getByRole('button', { name: 'Nuovo ciclo', exact: true })).toBeVisible();
    await activeBudgets.getByRole('link', { name: 'Storico', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/it/budgets/history\\?user=${ownerId}import { randomUUID } from 'node:crypto';
import { test, expect } from './fixtures';
import { fixtureDatabase } from './e2e-database';
import { readFixture } from './e2e-environment';

test('shows cycle context, exposes its action and links to scoped history', async ({ page }) => {
  await page.goto('/it/budgets');
  await expect(
    page.getByRole('heading', { name: 'Budget di E2E User', exact: true })
  ).toBeAttached();
  await page.getByRole('button', { name: 'Nuovo ciclo', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('E2E User');
  await expect(page.getByRole('dialog')).toContainText('Nuovo inizio');
  await expect(page.getByRole('dialog')).toContainText('Non avviene alcun rinnovo automatico.');
  await expect(page.getByRole('dialog')).toContainText('Ciclo chiuso nello storico');
  await expect(page.getByRole('dialog')).toContainText('date incluse');
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await page.getByRole('link', { name: 'Storico', exact: true }).click();
  await expect(page).toHaveURL(/budgets\/history\?user=/);
  await expect(page.getByRole('heading', { name: 'Cicli chiusi di E2E User' })).toBeVisible();
});
test('explains partial transaction days and shows the included categories', async ({ page }) => {
  await page.goto('/it/budgets');
  await page.getByRole('link', { name: /Apri dettagli budget: E2E Food Budget/ }).click();
  await expect(page.getByRole('heading', { name: 'E2E Food Budget', exact: true })).toBeVisible();
  const preview = page.getByText(/8 di \d+ transazioni/);
  await expect(preview).toBeVisible();
  const total = Number((await preview.innerText()).match(/8 di (\d+)/)?.[1]);
  expect(total).toBeGreaterThanOrEqual(120);
  await expect(page.getByRole('heading', { name: /parziale · totale completo/ })).toBeVisible();
  await page.getByText('Categorie incluse (1)', { exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Cerca categorie incluse' })).toHaveCount(0);
  await expect(page.getByText('E2E Food', { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: `Vedi tutte (${total})`, exact: true }).click();
  await expect(page).toHaveURL(/categories=e2e_food/);
});
test('makes the trend available with keyboard values and a data table', async ({ page }) => {
  await page.goto('/it/budgets');
  await page.getByText('Spesa cumulata', { exact: true }).click();
  const slider = page.getByRole('slider', { name: 'Giorno da consultare' });
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue('0');
  await page.getByText('Dati giornalieri', { exact: true }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Uscite nette cumulative' })).toBeVisible();
});
test('previews the annual allowance before saving', async ({ page }) => {
  await page.goto('/it/budgets');
  await page.getByRole('link', { name: /Apri dettagli budget: E2E Food Budget/ }).click();
  await page.getByRole('button', { name: 'Modifica budget', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Annuale', { exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Obiettivo annuo', exact: true }).fill('1200');
  await expect(dialog).toContainText('100,00');
  await expect(dialog).toContainText('per periodo');
  await dialog.getByRole('button', { name: 'Annulla', exact: true }).click();
});
test('keeps budgets and detail readable at narrow widths, in both themes and with zoom', async ({
  page,
}, testInfo) => {
  for (const locale of ['it', 'en']) {
    await page.addInitScript(
      (theme) => localStorage.setItem('wp-theme', theme),
      locale === 'en' ? 'dark' : 'light'
    );
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${locale}/budgets`);
      await expect(page.locator('[data-testid="budgets-fab-add"]:visible')).toBeVisible();
      await expect(
        page.getByRole('heading', {
          name: locale === 'it' ? 'Budget' : 'Budgets',
          exact: true,
          level: 1,
        })
      ).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`budgets-${locale}-${width}.png`) });
      const card = page
        .getByRole('link', { name: /Apri dettagli budget|Open budget details/i })
        .first();
      await card.click();
      await expect(page.locator('#main-budget-detail:visible')).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    }
  }
  await page.setViewportSize({ width: 640, height: 900 });
  await page.goto('/en/budgets');
  await page.locator('html').evaluate((e) => {
    e.style.zoom = '2';
  });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
});

test('creates a shared-category envelope with a long name and exposes the over-limit state', async ({
  page,
}) => {
  await page.goto('/it/budgets');
  await page.locator('[data-testid="budgets-fab-add"]:visible').click();
  const form = page.getByRole('dialog');
  await form.getByRole('textbox', { name: 'Importo', exact: true }).fill('10');
  await form
    .getByRole('textbox', { name: 'Descrizione', exact: true })
    .fill('Budget per le spese ricorrenti della famiglia con descrizione molto lunga');
  await form.getByRole('combobox', { name: /^Categorie/ }).click();
  const picker = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Categorie', exact: true }) });
  await picker.getByRole('option', { name: /E2E Food E2E Food Budget/ }).click();
  await picker.getByRole('button', { name: 'Chiudi finestra', exact: true }).click();
  await expect(form).toContainText('Categorie condivise con: E2E Food Budget');
  await form.getByRole('button', { name: 'Crea budget', exact: true }).click();
  await expect(form).toBeHidden();
  await page.reload();
  await expect(page.getByText('Limite superato', { exact: true })).toBeVisible();
  const card = page.getByRole('link', { name: /Apri dettagli budget: Budget per le spese/ });
  await expect(card).toHaveAccessibleName(/Superato di/);
});
test('keeps cycle management available after deleting every envelope', async ({ page }) => {
  const db = fixtureDatabase();
  const { groupId } = readFixture();
  const budgetId = randomUUID();
  const periodId = randomUUID();
  let ownerId: string | undefined;
  try {
    const [owner] =
      await db`select id from users where group_id=${groupId} and name='E2E Budget Owner'`;
    ownerId = owner?.id;
    if (!ownerId) throw new Error('Missing isolated budget owner');
    await db`insert into budgets(id,description,amount,type,categories,user_id,group_id)
      values(${budgetId},'E2E Delete Budget',10,'monthly','["e2e_food"]'::jsonb,${ownerId},${groupId})`;
    await db`insert into budget_periods(id,user_id,group_id,start_date,is_active)
      values(${periodId},${ownerId},${groupId},(now() at time zone 'Europe/Rome')::date - 1,true)`;

    // Use the entry point even if the user did not first visit the budgets list.
    await page.goto(`/it/budgets/${budgetId}`);
    const remove = page.getByRole('button', { name: 'Elimina budget', exact: true });
    await remove.click();
    const confirmation = page.getByRole('dialog', { name: 'Eliminare il budget?' });
    await expect(confirmation).toContainText('I movimenti e i cicli già chiusi non cambieranno.');
    await confirmation.getByRole('button', { name: 'Annulla', exact: true }).click();
    await expect(remove).toBeFocused();
    await remove.click();
    await confirmation.getByRole('button', { name: 'Elimina', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/it/budgets\\?user=${ownerId}$`));
    await expect(page.getByRole('link', { name: /Apri dettagli budget:/ })).toHaveCount(0);
    await expect(page.getByText('Nessun budget', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Azioni del periodo' }).click();
    await page.getByRole('menuitem', { name: 'Chiudi ciclo' }).click();
    const close = page.getByRole('dialog', { name: 'Chiudi ciclo' });
    await expect(close).toContainText('Nessun nuovo ciclo verrà avviato.');
    await close.getByRole('button', { name: 'Chiudi ciclo', exact: true }).click();
    await expect(close).toBeHidden();
    await page.reload();
));
    await expect(
      page.getByRole('heading', { name: 'Cicli chiusi di E2E Budget Owner' })
    ).toBeVisible();
    expect(
      await db`select id, is_active, budgets_snapshot from budget_periods where user_id=${ownerId}`
    ).toEqual([{ id: periodId, is_active: false, budgets_snapshot: [] }]);
  } finally {
    await db`delete from budget_periods where id=${periodId}`;
    await db`delete from budgets where id=${budgetId}`;
    await db.end();
  }
});
test('compares a renamed envelope using the saved cycle and opens read-only history', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/it/budgets');
  await page.getByRole('link', { name: /Apri dettagli budget: E2E Food Budget/ }).click();
  const comparison = page.getByRole('region', { name: 'Confronto con il ciclo precedente' });
  await expect(comparison).toContainText('E2E Previous Food');
  await expect(comparison).toContainText(/18,00/);
  await expect(comparison).toContainText(/450,00/);
  await expect(comparison).not.toContainText('Differenza di spesa:');
  await comparison.getByRole('link', { name: 'Apri ciclo precedente' }).click();
  await expect(page).toHaveURL(/reports\/periods\//);
  const overviewUrl = page.url();
  const { pathname, search, searchParams } = new URL(overviewUrl);
  const overview = page.locator('#main-report-period-detail:visible');
  const snapshot = page.locator('#main-report-period-snapshot:visible');
  const saved = page.getByRole('region', { name: 'Buste salvate' });
  expect(searchParams.get('from')).toMatch(/^\/budgets\//);
  await expect(saved).toHaveCount(0);
  await expect(overview.getByText('Correggi storico', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Modifica date', exact: true })).toBeHidden();
  await overview.getByText('Correggi storico', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Modifica date', exact: true })).toBeVisible();

  const back = page.getByRole('banner').getByRole('link', { name: 'Torna indietro' });
  await page.getByRole('link', { name: 'Dati salvati alla chiusura' }).click();
  await expect(page).toHaveURL(/\/snapshot(?:\?|$)/);
  await expect(saved).toContainText('E2E Previous Food');
  await expect(saved).toContainText(/18,00/);
  await expect(overview).toHaveCount(0);
  await expect(snapshot.locator('summary')).toHaveCount(0);
  await expect(snapshot.getByRole('button', { name: 'Modifica date', exact: true })).toHaveCount(0);
  await expect(back).toHaveAttribute('href', pathname + search);
  await back.click();
  await expect(page).toHaveURL(overviewUrl);
  await expect(overview).toBeVisible();

  await page.getByRole('link', { name: 'Confronto cicli' }).click();
  await expect(page).toHaveURL(/\/comparison(?:\?|$)/);
  await expect(page.locator('#budget-cycle-comparison')).toBeVisible();
  await expect(saved).toHaveCount(0);
  await expect(back).toHaveAttribute('href', pathname + search);
  await back.click();
  await expect(page).toHaveURL(overviewUrl);
  await expect(overview).toBeVisible();

  await page.getByRole('link', { name: 'Categorie e movimenti' }).click();
  await expect(page).toHaveURL(/\/activity(?:\?|$)/);
  await expect(page.locator('#period-live-categories')).toBeVisible();
  await expect(saved).toHaveCount(0);
  await expect(back).toHaveAttribute('href', pathname + search);
  await back.click();
  await expect(page).toHaveURL(overviewUrl);
  await expect(overview).toBeVisible();

  await expect(back).toHaveAttribute('href', '/it' + searchParams.get('from'));
  await back.click();
  await expect(page.locator('#main-budget-detail:visible')).toBeVisible();
});
