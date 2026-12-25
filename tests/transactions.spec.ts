import { randomUUID } from 'node:crypto';
import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { test, expect } from './fixtures';
import { readFixture } from './e2e-environment';

test('shows the seeded ledger and loads another page', async ({ page }) => {
  await page.goto('/it/transactions');
  await expect(page.locator('[data-testid="transactions-fab-add"]:visible')).toBeVisible();
  const rows = page.locator('[data-testid^="transaction-row-"]');
  await expect(rows.first()).toBeVisible();
  const before = await rows.count();
  await page.getByRole('button', { name: /carica altri|more/i }).click();
  await expect.poll(() => rows.count()).toBeGreaterThan(before);
});

test('switches recurring tabs and opens the recurring creation form', async ({ page }) => {
  await page.goto('/it/transactions');
  await page.getByRole('tab', { name: 'Ricorrenti' }).click();
  await expect(page).toHaveURL(/tab=Recurrent/);
  await expect(page.getByText('E2E Recurring', { exact: true })).toBeVisible();
  await expect(page.locator('button:has(svg.lucide-play)')).toHaveCount(0);
  await page.getByTestId('recurring-fab-add').click();
  await expect(page).toHaveURL(/modal=recurring/);
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('deep-links to the recurring tab with real seeded content', async ({ page }) => {
  await page.goto('/it/transactions?tab=Recurrent');
  await expect(page.getByRole('tab', { name: 'Ricorrenti' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByText('E2E Recurring', { exact: true })).toBeVisible();
});

test('requires valid input in the transaction form', async ({ page }) => {
  await page.goto('/it/transactions');
  await page.locator('[data-testid="transactions-fab-add"]:visible').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('radiogroup', { name: 'Tipo' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Crea movimento', exact: true }).click();
  await expect(dialog.getByText('La descrizione deve contenere almeno 2 caratteri')).toBeVisible();
});

test('creates a transaction and keeps it after a reload', async ({ page }) => {
  const description = `E2E Created ${randomUUID()}`;
  await page.goto('/it/budgets');
  const budget = page.getByRole('link', { name: /Apri dettagli budget: E2E Food Budget/ });
  await expect(budget).toContainText('120,00');
  await page.goto('/it/accounts');
  await expect(page.getByRole('main')).toContainText('10.000,00');
  await page.goto('/it/transactions');
  await page.locator('[data-testid="transactions-fab-add"]:visible').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Descrizione', { exact: true }).fill(description);
  await dialog.locator('input[placeholder="0,00"]').fill('10');
  const category = dialog.getByRole('combobox', { name: 'Categoria', exact: true });
  await category.click();
  await expect(dialog).toHaveCount(1);
  await expect(dialog).toHaveAccessibleName('Scegli categoria');
  const search = dialog.getByRole('searchbox', { name: 'Cerca per nome' });
  await search.fill('zzz');
  await expect(dialog.getByRole('status')).toContainText('Nessuna categoria trovata');
  await search.press('Escape');
  await expect(category).toBeFocused();
  await expect(dialog.getByLabel('Descrizione', { exact: true })).toHaveValue(description);
  await expect(dialog.locator('input[placeholder="0,00"]')).toHaveValue('10.00');
  await category.click();
  await expect(search).toHaveValue('');
  await search.fill('food');
  await search.press('ArrowDown');
  const result = dialog.getByRole('option', { name: 'E2E Food', exact: true });
  await expect(result).toBeFocused();
  await result.press('Enter');
  await expect(category).toContainText('E2E Food');
  await dialog.getByRole('button', { name: 'Crea movimento', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.locator('[data-testid^="transaction-row-"]:visible').filter({ hasText: description })
  ).toHaveCount(1);
  await expect(
    page.getByRole('heading', { name: 'Non siamo riusciti a caricare i movimenti' })
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.locator('[data-testid^="transaction-row-"]:visible').filter({ hasText: description })
  ).toHaveCount(1);
  await page.goto('/it/budgets');
  await expect(budget).toContainText(/Speso:\s*130,00/);
  await page.goto('/it/home');
  await expect(page.getByRole('main')).toContainText(/9[.\s]?990,00/);
  await page.goto('/it/accounts');
  await expect(page.getByRole('main')).toContainText(/9[.\s]?990,00/);
});

test('updates its own transaction, cancels deletion and then deletes it persistently', async ({
  page,
  transaction,
}) => {
  await page.goto(`/it/transactions?q=${encodeURIComponent(transaction.description)}`);
  const row = page.locator(`[data-testid="transaction-row-${transaction.id}"]:visible`);
  await expect(row).toBeVisible();
  await row.click();
  const updated = `${transaction.description} Updated`;
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Descrizione', { exact: true }).fill(updated);
  await dialog.getByRole('button', { name: 'Salva movimento', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText(updated);
  await expect(
    page.getByRole('heading', { name: 'Non siamo riusciti a caricare i movimenti' })
  ).toHaveCount(0);
  await page.reload();
  await expect(row).toContainText(updated);
  await row.click();
  await page.getByTestId('transaction-form-delete').click();
  const confirmation = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Elimina movimento', exact: true }) });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Annulla', exact: true }).click();
  await expect(confirmation).toBeHidden();
  await page.getByTestId('transaction-form-delete').click();
  await confirmation.getByRole('button', { name: 'Elimina movimento', exact: true }).click();
  await expect(confirmation).toBeHidden();
  await page.reload();
  await expect(row).toHaveCount(0);
});

test('keeps both tabs readable on mobile and desktop and recovers from an empty search', async ({
  page,
}, testInfo) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/it/transactions');
    await expect(page.getByRole('tabpanel', { name: 'Registrati', exact: true })).toBeVisible();
    await expect(page.locator('[data-testid^="transaction-row-"]').first()).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await expect(page.getByRole('heading', { name: 'Movimenti', exact: true })).toBeVisible();
    await expect(page.getByText('Totale caricato', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`transactions-${width}.png`) });
    await page.getByRole('tab', { name: 'Ricorrenti', exact: true }).click();
    await expect(page.getByText(/Mensile.*E2E Account/)).toBeVisible();
    await page.getByRole('radio', { name: 'In pausa 0', exact: true }).click();
    await expect(
      page.getByText('Non ci sono serie in pausa con questa prospettiva.')
    ).toBeVisible();
    await page.getByRole('button', { name: 'Mostra tutte le serie', exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath(`recurring-${width}.png`) });
  }
  await page.getByRole('tab', { name: 'Registrati', exact: true }).click();
  await page.getByRole('searchbox').fill('NoSuchTransactionUnique');
  await expect(page.getByText('Nessun risultato con i filtri applicati.')).toBeVisible();
  await page.getByRole('button', { name: 'Azzera filtri', exact: true }).click();
  await expect(page.locator('[data-testid^="transaction-row-"]').first()).toBeVisible();
});

test('keeps recurring URL filters and supports pause, undo and reload', async ({ page }) => {
  await page.goto('/it/transactions?tab=Recurrent&recurringSearch=E2E&recurringStatus=active');
  await expect(page.getByRole('searchbox', { name: 'Cerca ricorrenze' })).toHaveValue('E2E');
  await page.getByRole('button', { name: 'Azioni per E2E Recurring' }).click();
  await page.getByRole('menuitem', { name: 'Pausa', exact: true }).click();
  await expect(page.getByText('E2E Recurring', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await expect(page.getByText('E2E Recurring', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Attivi 1', exact: true })).toBeChecked();
  const recordedTab = page.getByRole('tab', { name: 'Registrati', exact: true });
  await expect(recordedTab).toBeEnabled();
  await recordedTab.click();
  await expect(page).toHaveURL(
    (url) => !url.searchParams.has('tab') && url.searchParams.get('recurringSearch') === 'E2E'
  );
  await expect(recordedTab).toHaveAttribute('aria-selected', 'true');
  const recorded = page.getByRole('tabpanel', { name: 'Registrati', exact: true });
  await recorded.getByRole('searchbox').fill('E2E Seed');
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('E2E Seed');
  expect(new URL(page.url()).searchParams.get('recurringSearch')).toBe('E2E');
  await page.getByRole('tab', { name: 'Ricorrenti', exact: true }).click();
  const recurring = page.getByRole('tabpanel', { name: 'Ricorrenti', exact: true });
  await expect(recurring.getByRole('searchbox', { name: 'Cerca ricorrenze' })).toHaveValue('E2E');
});

test('keeps 1500 import rows keyboard reachable and retains preview decisions', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/it/transactions');
  await page.getByRole('button', { name: 'Importa', exact: true }).click();
  const header =
    'Tipo,Prodotto,Data di inizio,Data di completamento,Descrizione,Importo,Costo,Valuta,State,Saldo';
  const rows = Array.from(
    { length: 1500 },
    (_, i) =>
      `Pagamento con carta,Attuale,2026-10-01 12:00:00,2026-10-01 12:00:00,Import Fixture ${i},-1.00,0.00,EUR,COMPLETATO,100.00`
  );
  await page.locator('#import-file-input').setInputFiles({
    name: 'fixture.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([header, ...rows].join('\n')),
  });
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await expect(
    page.getByText("1500 di 1500 righe selezionate per l'import", { exact: true })
  ).toBeVisible();
  const checkboxes = page.getByRole('checkbox');
  await expect(checkboxes).toHaveCount(50);
  const labels = await checkboxes.evaluateAll((items) =>
    items.map((item) => item.getAttribute('aria-label'))
  );
  expect(new Set(labels).size).toBe(50);
  await checkboxes.first().focus();
  await page.keyboard.press('Space');
  await expect(checkboxes.first()).not.toBeChecked();
  await page.getByRole('button', { name: 'Indietro', exact: true }).click();
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await expect(
    page.getByText("1499 di 1500 righe selezionate per l'import", { exact: true })
  ).toBeVisible();
  await expect(checkboxes.first()).not.toBeChecked();
  await page.getByRole('button', { name: 'Successiva', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Pagina 2 di 30', { exact: true })).toBeVisible();
  await expect(checkboxes).toHaveCount(50);
  await expect(
    page.getByText("1499 di 1500 righe selezionate per l'import", { exact: true })
  ).toBeFocused();
  await page.getByRole('button', { name: 'Deseleziona tutte', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText("0 di 1500 righe selezionate per l'import", { exact: true })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Seleziona tutte (1500)', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText("1500 di 1500 righe selezionate per l'import", { exact: true })
  ).toBeVisible();
});

test('reflows in English, dark mode, reduced motion and 200 percent zoom', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('wp-theme', 'dark'));
  for (const width of [320, 640]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en/transactions');
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible();
    if (width === 640)
      await page.locator('html').evaluate((element) => {
        element.style.zoom = '2';
      });
    await expect(page.locator('[data-testid^="transaction-row-"]').first()).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await expect(page.locator('[data-testid^="transaction-row-"]').first()).toContainText(
      /€\d+\.\d{2}/
    );
    const labelsFit = await page
      .getByRole('navigation', { name: 'Primary navigation' })
      .locator('a')
      .evaluateAll((links) =>
        links.every((link) => {
          const label = link.querySelector('span:last-child');
          return (
            !label || label.getBoundingClientRect().width <= link.getBoundingClientRect().width
          );
        })
      );
    expect(labelsFit).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`transactions-en-dark-${width}.png`) });
    await page.getByRole('tab', { name: 'Recurring', exact: true }).click();
    await expect(page.getByText('E2E Recurring', { exact: true })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`recurring-en-dark-${width}.png`) });
  }
});

test('switches ledger panels over the network and preserves each view history on tablet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 900 });
  await page.goto('/it/transactions?q=E2E&recurringSearch=Recurring&recurringStatus=active');
  await expect(page.getByRole('radio', { name: 'Seleziona Tutti', exact: true })).toBeChecked();
  await expect(page.getByRole('region', { name: 'Vista dei movimenti' })).toHaveCount(0);
  const recorded = page.getByRole('tab', { name: 'Registrati', exact: true });
  const recurring = page.getByRole('tab', { name: 'Ricorrenti', exact: true });
  await expect(page.getByRole('searchbox')).toHaveValue('E2E');
  await expect(recorded).toHaveAttribute('aria-selected', 'true');
  await expect(recorded).toBeEnabled();
  await expect(recurring).toBeEnabled();
  await recorded.focus();
  await expect(recorded).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(recurring).toBeFocused();
  // Moving focus is not activation: no offscreen read on arrow navigation.
  await expect(recorded).toHaveAttribute('aria-selected', 'true');

  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const request = new Promise<void>((resolve) => {
    entered = resolve;
  });
  await page.route(/\/it\/transactions\?.*tab=Recurrent/, async (route) => {
    entered();
    await gate;
    await route.continue();
  });
  try {
    await page.keyboard.press('Enter');
    await request;
    await expect(page.getByText('Caricamento della vista…', { exact: true })).toHaveCount(1);
    await expect(recorded).toHaveAttribute('aria-selected', 'true');
  } finally {
    release();
  }
  await expect(recurring).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('searchbox', { name: 'Cerca ricorrenze' })).toHaveValue('Recurring');
  await expect(page.getByRole('button', { name: /E2E Recurring.*Mensile/ })).toBeVisible();
  for (const width of [320, 390, 768, 820, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.goBack();
  await expect(recorded).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('searchbox')).toHaveValue('E2E');
  await page.goForward();
  await expect(recurring).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('searchbox', { name: 'Cerca ricorrenze' })).toHaveValue('Recurring');
});

test('protects an unsaved transaction and returns focus to the opener', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/it/transactions');
  const fab = page.locator('[data-testid="transactions-fab-add"]:visible');
  await fab.click();
  const dialog = page.getByRole('dialog');
  const draft = dialog.getByLabel('Descrizione', { exact: true });
  await draft.fill('Bozza non inviata');
  const category = dialog.getByRole('combobox', { name: 'Categoria', exact: true });
  await category.click();
  await expect(dialog.getByRole('searchbox', { name: 'Cerca per nome' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(category).toBeFocused();
  await expect(draft).toHaveValue('Bozza non inviata');

  await page.keyboard.press('Escape');
  const keep = dialog.getByRole('button', { name: 'Continua a modificare', exact: true });
  await expect(dialog).toHaveAccessibleName('Scartare le modifiche?');
  await expect(keep).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(category).toBeFocused();
  await expect(draft).toHaveValue('Bozza non inviata');

  await page.locator('[data-slot=drawer-overlay]').click({ position: { x: 4, y: 4 } });
  await expect(keep).toBeVisible();
  await keep.click();
  await expect(draft).toHaveValue('Bozza non inviata');
  await dialog.getByRole('button', { name: 'Annulla', exact: true }).click();
  await dialog.getByRole('button', { name: 'Scarta modifiche', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(fab).toBeFocused();
  await fab.click();
  await expect(draft).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(fab).toBeFocused();
});

test('keeps signed amounts indivisible on narrow ledger and Home rows', async ({ page }) => {
  test.setTimeout(60_000);
  const description = `E2E Amount Layout With A Long Description ${randomUUID()}`;
  const query = `?q=${encodeURIComponent(description)}`;
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/it/transactions');
  await page.locator('[data-testid="transactions-fab-add"]:visible').click();
  await expect(page).toHaveURL(/[?&]modal=transaction(?:&|$)/);
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Descrizione', { exact: true }).fill(description);
  await dialog.locator('input[placeholder="0,00"]').fill('10');
  await dialog.getByRole('combobox', { name: 'Categoria', exact: true }).click();
  await dialog.getByRole('option', { name: 'E2E Food', exact: true }).click();
  await dialog.getByRole('button', { name: 'Crea movimento', exact: true }).click();
  await expect(dialog).toBeHidden();
  // Closing the drawer updates React immediately, but nuqs flushes the URL
  // separately. Do not start a document navigation during that URL update.
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/it/transactions' &&
      !url.searchParams.has('modal') &&
      !url.searchParams.has('editId')
  );
  await expect(page.getByText('Movimento creato', { exact: true })).toBeVisible();
  // Create through the application; raw fixture INSERTs don't invalidate Home's tagged cache.
  try {
    for (const [locale, width, zoom] of [
      ['it', 320, 1],
      ['it', 390, 1],
      ['en', 640, 2],
    ] as const) {
      for (const route of ['transactions', 'home'] as const) {
        // Each measurement opens a fresh document. A routed update from the
        // form's page must not compete with Playwright's hard navigation.
        const measurement = await page.context().newPage();
        try {
          await setupClerkTestingToken({ page: measurement });
          await measurement.setViewportSize({ width, height: 900 });
          await measurement.goto(`/${locale}/${route}${route === 'transactions' ? query : ''}`);
          if (zoom === 2) await measurement.locator('html').evaluate((e) => (e.style.zoom = '2'));
          const row =
            route === 'transactions'
              ? measurement
                  .locator('[data-testid^="transaction-row-"]:visible')
                  .filter({ hasText: description })
              : measurement.getByRole('button', { name: new RegExp(description) });
          const amount = row.getByText(locale === 'it' ? /-10,00/ : /-€10\.00/);
          await expect(amount).toBeVisible();
          const geometry = await amount.evaluate((e) => {
            const range = document.createRange();
            range.selectNodeContents(e);
            const lines = [
              ...new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.y)),
            ];
            return {
              count: lines.length,
              overflow: document.documentElement.scrollWidth > window.innerWidth,
            };
          });
          expect(geometry, `${locale}/${route} at ${width}px, zoom ${zoom}`).toEqual({
            count: 1,
            overflow: false,
          });
        } finally {
          await measurement.close();
        }
      }
    }
  } finally {
    const created = page
      .locator('[data-testid^="transaction-row-"]:visible')
      .filter({ hasText: description });
    await created.click();
    await page.getByTestId('transaction-form-delete').click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Elimina movimento', exact: true })
      .click();
    await expect(created).toHaveCount(0);
  }
});

test('imports a CSV on its own page and returns to the same ledger filters', async ({ page }) => {
  const { accountId, userId } = readFixture();
  const description = `E2E Import ${randomUUID()}`;
  const filters = new URLSearchParams({
    q: description,
    account: accountId,
    user: userId,
    dateRange: 'all',
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/it/transactions?${filters}`);
  const ledger = page.getByRole('main');
  await ledger.getByRole('link', { name: 'Importa', exact: true }).click();
  await expect(page).toHaveURL(/\/it\/transactions\/import\?/);
  const importer = page.getByRole('main').and(page.locator('#main-transactions-import'));
  await expect(importer.getByRole('heading', { name: 'Scegli un file' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const file = importer.locator('input[type="file"]');
  await expect(file).toBeEnabled();
  await file.setInputFiles({
    name: 'invalid.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('unsupported,columns'),
  });
  await expect(importer.getByRole('alert')).toContainText('Impossibile leggere il file');

  await file.setInputFiles({
    name: '2025-nov.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'Colonna 1,Day,What,Categoria,Shared,Member A,Member B',
        `11,1,${description},,"€ 16,84",,`,
      ].join('\n')
    ),
  });
  const matching = importer.getByRole('heading', { name: 'Abbina i conti' });
  await expect(matching).toBeFocused();
  // Chromium supports cancelling same-document history traversals.
  if (await page.evaluate(() => Boolean(window.navigation))) {
    await matching.click();
    await Promise.all([
      page.waitForEvent('dialog').then((dialog) => dialog.dismiss()),
      page.evaluate(() => window.history.back()),
    ]);
    await expect(matching).toBeVisible();
  }
  await Promise.all([
    page.waitForEvent('dialog').then((dialog) => dialog.dismiss()),
    importer.getByRole('link', { name: 'Torna ai movimenti' }).click(),
  ]);
  await expect(matching).toBeVisible();

  const account = importer.getByRole('combobox', { name: /^Conto per / });
  const next = importer.getByRole('button', { name: 'Continua', exact: true });
  await next.click();
  await expect(account).toHaveAttribute('aria-invalid', 'true');
  await account.click();
  await page.getByRole('option', { name: 'E2E Account', exact: true }).click();
  await next.click();

  await expect(importer.getByRole('heading', { name: 'Controlla le righe' })).toBeFocused();
  await expect(importer.getByRole('region', { name: 'Righe dell’anteprima' })).toContainText(
    description
  );
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  const submit = importer.getByRole('button', { name: 'Importa 1 riga', exact: true });
  await expect(submit).toBeDisabled();
  await expect(importer.getByText('Assegna una categoria a 1 riga selezionata.')).toBeVisible();
  const category = importer.getByRole('combobox', { name: 'Categoria', exact: true });
  await expect(category).toHaveAttribute('aria-invalid', 'true');
  await category.click();
  const dialog = page.getByRole('dialog', { name: 'Categoria', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('searchbox', { name: 'Cerca per nome' }).fill('food');
  await dialog.getByRole('option', { name: 'E2E Food', exact: true }).click();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(importer.getByRole('heading', { name: 'Ricevuta di importazione' })).toBeFocused();
  await expect(importer.getByText('1 movimento importato', { exact: true })).toBeVisible();
  await importer.getByRole('link', { name: 'Vedi i movimenti' }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/it/transactions' &&
      url.searchParams.get('q') === description &&
      url.searchParams.get('account') === accountId &&
      url.searchParams.get('user') === userId
  );
  const row = page
    .locator('[data-testid^="transaction-row-"]:visible')
    .filter({ hasText: description });
  await expect(row).toHaveCount(1);
  await page.reload();
  await expect(row).toHaveCount(1);
});
