import { randomUUID } from 'node:crypto';
import { test, expect } from './fixtures';
import { fixtureDatabase } from './e2e-database';
import { readFixture } from './e2e-environment';

test.use({ actionTimeout: 8_000, navigationTimeout: 12_000 });

test('persists account defaults and preserves the saved classification on reopen', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const name = `E2E account ${randomUUID()}`;
  const fixture = readFixture();
  const db = fixtureDatabase();
  const currentDefault = async () => {
    const [row] = await db`select default_account_id from users where id=${fixture.userId}`;
    return row?.default_account_id ?? null;
  };
  const existingDefault = await currentDefault();
  try {
    await page.goto('/it/accounts?modal=account', { waitUntil: 'domcontentloaded' });
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('checkbox', { name: 'Predefinito' })).not.toBeChecked();
    await dialog.getByLabel('Nome', { exact: true }).fill(name);
    await dialog.getByText('Risparmio', { exact: true }).click();
    await expect(dialog.getByRole('radio', { name: 'Riserva', exact: true })).toBeChecked();
    await dialog.getByText('Spendibile', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Crea conto', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const [created] = await db`select id, liquidity from accounts where name=${name}`;
    expect(created?.liquidity).toBe('spendable');
    expect(await currentDefault()).toBe(existingDefault);

    const editPath = `/it/accounts?modal=account&editId=${created!.id}`;
    await page.goto(editPath, { waitUntil: 'domcontentloaded' });
    await expect(dialog.getByRole('radio', { name: 'Risparmio', exact: true })).toBeChecked();
    await expect(dialog.getByRole('radio', { name: 'Spendibile', exact: true })).toBeChecked();
    const defaultCheckbox = dialog.getByRole('checkbox', { name: 'Predefinito' });
    await expect(defaultCheckbox).not.toBeChecked();
    await defaultCheckbox.click();
    await dialog.getByRole('button', { name: 'Annulla', exact: true }).click();
    await expect(dialog).toHaveAccessibleName('Scartare le modifiche?');
    await dialog.getByRole('button', { name: 'Continua a modificare', exact: true }).click();
    await expect(defaultCheckbox).toBeChecked();
    await dialog.getByRole('button', { name: 'Annulla', exact: true }).click();
    await dialog.getByRole('button', { name: 'Scarta modifiche', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(await currentDefault()).toBe(existingDefault);
    await page.goto(editPath, { waitUntil: 'domcontentloaded' });
    await expect(defaultCheckbox).not.toBeChecked();
    await defaultCheckbox.click();
    await dialog.getByRole('button', { name: 'Salva modifiche', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(await currentDefault()).toBe(created!.id);
    await page.goto(editPath, { waitUntil: 'domcontentloaded' });
    await expect(defaultCheckbox).toBeChecked();
  } finally {
    try {
      await db`update users set default_account_id=${existingDefault} where id=${fixture.userId}`;
      await db`delete from accounts where name=${name} and group_id=${fixture.groupId}`;
    } finally {
      await db.end();
    }
  }
});
