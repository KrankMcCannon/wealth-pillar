import { test, expect } from './fixtures';
import { readFixture } from './e2e-environment';

test.describe('Dashboard navigation', () => {
  test('opens account activity, filtered history and the existing edit form while preserving the member', async ({
    page,
  }) => {
    const fixture = readFixture();
    await page.goto(`/it/accounts?user=${fixture.userId}`);
    await page
      .getByRole('region', { name: 'Conti quotidiani' })
      .getByTestId(`account-card-${fixture.accountId}`)
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/accounts/${fixture.accountId}\\?user=${fixture.userId}`)
    );
    await expect(
      page.getByRole('heading', { name: 'Ultimi movimenti', exact: true })
    ).toBeVisible();
    await expect(
      page.locator('#main-account-detail').getByText('E2E Seed', { exact: false }).first()
    ).toBeVisible();

    await page.getByRole('button', { name: 'Modifica conto', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();

    await page.getByRole('link', { name: 'Vedi tutti i movimenti', exact: true }).click();
    await expect(page).toHaveURL(/\/transactions\?/);
    const ledgerUrl = new URL(page.url());
    expect(ledgerUrl.searchParams.get('account')).toBe(fixture.accountId);
    expect(ledgerUrl.searchParams.get('user')).toBe(fixture.userId);
    const view = page.getByRole('region', { name: 'Vista dei movimenti' });
    await expect(view).toContainText('Movimenti del conto: E2E Account');
    await expect(view.getByText(/^Persona:/)).toHaveCount(0);
    const personChip = page.getByRole('radio', { name: 'Seleziona E2E User', exact: true });
    await expect(personChip).toBeChecked();
    const originalAccount = ledgerUrl.searchParams.get('from');
    expect(originalAccount).toBe(`/accounts/${fixture.accountId}?user=${fixture.userId}`);
    const filtersTrigger = page.getByRole('button', { name: 'Filtri', exact: true });
    await expect(filtersTrigger).toHaveText('Filtri');
    await expect(filtersTrigger).toBeEnabled();

    await page.getByRole('searchbox').fill('nessun movimento sintetico corrispondente');
    await expect(page.getByText('Nessun risultato con i filtri applicati.')).toBeVisible();
    await page.getByRole('button', { name: 'Azzera filtri del conto' }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBeNull();
    const reset = new URL(page.url()).searchParams;
    expect(reset.get('account')).toBe(fixture.accountId);
    expect(reset.get('user')).toBe(fixture.userId);
    expect(reset.get('from')).toBe(originalAccount);
    await expect(page.getByRole('button', { name: /E2E Seed/ }).first()).toBeVisible();
    await view.getByRole('link', { name: 'Torna al conto' }).click();
    await expect(page.locator('#main-account-detail')).toBeVisible();
    await page.getByRole('banner').getByRole('link', { name: 'Torna indietro' }).click();
    await expect(page).toHaveURL(new RegExp(`/accounts\\?user=${fixture.userId}`));

    await page
      .getByRole('region', { name: 'Conti quotidiani' })
      .getByTestId(`account-card-${fixture.accountId}`)
      .click();
    await page.getByRole('link', { name: 'Vedi tutti i movimenti', exact: true }).click();
    await expect(page).toHaveURL(/\/transactions\?/);
    await page.goBack();
    await expect(page.locator('#main-account-detail')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/accounts\\?user=${fixture.userId}`));
  });

  test('keeps the Home perspective when opening budget detail and works on phone and tablet', async ({
    page,
  }) => {
    const { userId } = readFixture();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`/it/home?user=${userId}`);
    const main = page.locator('#main-dashboard');
    const balance = main.getByRole('region', { name: 'Disponibile da spendere' });
    await expect(balance.getByText(/\d.*€/).first()).toBeVisible();
    const budget = main.getByRole('link', { name: /E2E Food Budget/ });
    await expect(budget).toBeVisible();
    await expect(main.getByRole('heading', { name: 'Prossime scadenze' })).toBeVisible();
    const recent = main.getByRole('region', { name: 'Ultimi movimenti' });
    await expect(recent.getByRole('button', { name: /E2E Seed/ }).first()).toBeVisible();
    await expect(main.getByText('Dati temporaneamente non disponibili.')).toHaveCount(0);
    for (const width of [360, 820]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
      const nav = page.getByRole('navigation', { name: 'Navigazione principale' });
      await expect
        .poll(() =>
          nav.evaluate((node) => [
            node.getBoundingClientRect().left,
            node.getBoundingClientRect().right,
          ])
        )
        .toEqual([0, width]);
    }
    await page.setViewportSize({ width: 360, height: 800 });
    await main.getByRole('button', { name: 'Aggiungi movimento' }).click();
    const form = page.getByRole('dialog');
    await expect(form).toBeVisible();
    const accountContext = form.getByRole('group', { name: 'Conto e data' });
    await expect(
      accountContext.getByRole('combobox', { name: 'Conto', exact: true })
    ).toContainText('E2E Account');
    await expect(accountContext.getByRole('button', { name: /Data/ })).toBeVisible();
    await expect(form.getByText(/Per .* · Da /)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(form).not.toBeVisible();
    await budget.click();
    await expect(page.locator('#main-budget-detail')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('from')).toBe(`/home?user=${userId}`);
    await page.getByRole('banner').getByRole('link', { name: 'Torna indietro' }).click();
    await expect(page).toHaveURL(new RegExp(`/home\\?user=${userId}$`));
    await expect(balance).toBeVisible();

    const edit = recent.getByRole('button', { name: /E2E Seed/ }).first();
    await edit.focus();
    await page.keyboard.press('Enter');
    await expect(form).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(form).toBeHidden();
    await expect(edit).toBeFocused();

    await page.goto('/it/home?user=00000000-0000-4000-8000-000000000001');
    await expect(
      main.getByRole('heading', { name: 'Questa persona non è più disponibile.' })
    ).toBeVisible();
    await expect(balance).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Aggiungi movimento' })).toHaveCount(0);
    const groupLink = main.getByRole('link', { name: 'Vedi il gruppo' });
    await expect(groupLink).toHaveAttribute('href', '/it/home');
    await groupLink.focus();
    await expect(groupLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/it\/home$/);
    await expect(balance.getByText(/\d.*€/).first()).toBeVisible();
  });

  test('keeps bottom navigation mounted while switching tabs', async ({ page }) => {
    await page.goto('/it/home');
    // The header becomes ready only after the client page sets it. Before that,
    // the prerendered anchor can legitimately perform a full document navigation.
    await expect(page.getByRole('banner').getByRole('heading', { level: 1 })).toBeVisible();

    const bottomNav = page.getByRole('navigation', { name: 'Navigazione principale' });
    await expect(bottomNav.first()).toBeVisible({ timeout: 10000 });

    const navElement = bottomNav.first();
    const navHandle = await navElement.elementHandle();
    expect(navHandle).not.toBeNull();

    await navElement.getByRole('link', { name: 'Movimenti' }).click();
    await page.waitForURL(/\/transactions/, { timeout: 10000 });

    const stillConnected = await page.evaluate((element) => element.isConnected, navHandle);
    expect(stillConnected).toBe(true);
  });

  test('navigates to budgets with the persistent navigation', async ({ page }) => {
    await page.goto('/it/home');
    // The header becomes ready only after the client page sets it. Before that,
    // the prerendered anchor can legitimately perform a full document navigation.
    await expect(page.getByRole('banner').getByRole('heading', { level: 1 })).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Navigazione principale' })
      .getByRole('link', { name: /Budget|Budgets/i })
      .click();

    await expect(page).toHaveURL(/\/budgets/, { timeout: 10000 });
    await expect(page.getByRole('navigation').first()).toBeVisible();
  });
});
