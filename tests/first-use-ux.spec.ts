import { test, expect } from './fixtures';
import { e2eBaseURL } from './e2e-environment';

test('keeps a main landmark and recovery link on 404 pages', async ({ page, browser }) => {
  for (const [locale, title, back] of [
    ['it', 'Pagina non trovata', 'Torna alla home'],
    ['en', 'Page not found', 'Back to home'],
  ] as const) {
    const response = await page.goto(`/${locale}/missing-page-for-ux-test`);
    expect(response?.status()).toBe(404);
    const main = page.getByRole('main');
    await expect(main).toHaveAttribute('lang', locale);
    await expect(main).toHaveCSS('display', 'flex');
    await expect(main.getByRole('heading', { name: title })).toBeVisible();
    await expect(main.getByRole('link', { name: back })).toHaveAttribute('href', `/${locale}/home`);
  }

  const context = await browser.newContext({ baseURL: e2eBaseURL, javaScriptEnabled: false });
  try {
    const noScripts = await context.newPage();
    const response = await noScripts.goto('/it/missing-page-for-ux-test');
    expect(response?.status()).toBe(404);
    const recovery = noScripts.getByRole('main').getByRole('link', { name: 'Torna alla home' });
    await expect(recovery).toBeVisible();
    await expect(recovery).toHaveAttribute('href', '/it/home');
  } finally {
    await context.close();
  }
});

test('offers first movement and budget guidance without requiring another onboarding step', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/it/home?welcome=1');
  const welcome = page.getByRole('region', { name: 'Il gruppo è pronto' });
  await expect(welcome.getByRole('link', { name: 'Vai ai budget' })).toHaveAttribute(
    'href',
    '/it/budgets'
  );
  const recordExpense = welcome.getByRole('button', { name: 'Registra una spesa' });
  await expect(recordExpense).toBeEnabled();
  await recordExpense.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await welcome.getByRole('button', { name: 'Non ora' }).click();
  await expect(welcome).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Aggiungi movimento' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aggiungi movimento' })).toBeFocused();
  await expect(page).not.toHaveURL(/[?&]welcome=/);
});
