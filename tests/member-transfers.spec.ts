import { randomUUID } from 'node:crypto';
import { test, expect } from './fixtures';
import { fixtureDatabase } from './e2e-database';
import { readFixture } from './e2e-environment';

test('records an opted-in member transfer without publishing the private destination', async ({
  page,
}) => {
  const { groupId, userId } = readFixture();
  const targetOwner = randomUUID();
  const target = randomUUID();
  const source = randomUUID();
  const db = fixtureDatabase();
  // Synthetic immutable ledger entries are removed by the isolated schema teardown.
  try {
    await db`insert into users(id,group_id,role,name,email,clerk_id)
      values(${targetOwner},${groupId},'member','E2E Recipient','e2e-recipient@example.test',${targetOwner})`;
    await db`insert into accounts(id,name,type,group_id,user_ids,balance,liquidity) values
      (${source},'E2E Transfer Source','payroll',${groupId},ARRAY[${userId}]::uuid[],0,'spendable'),
      (${target},'E2E Private Destination','payroll',${groupId},ARRAY[${targetOwner}]::uuid[],0,'spendable')`;
    await db`insert into member_transfer_settings(user_id,group_id,account_id) values(${targetOwner},${groupId},${target})`;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/it/transactions');
    await page.getByRole('link', { name: 'Trasferimenti tra membri' }).click();
    await expect(page).toHaveURL(/\/transactions\/people$/);
    const main = page.getByRole('main');
    await main.getByLabel('Destinatario').selectOption({ label: 'E2E Recipient' });
    await main.getByLabel('Conto di partenza').selectOption({ label: 'E2E Transfer Source' });
    await main.getByLabel('Importo in euro').fill('1,25');
    await expect(main).not.toContainText('E2E Private Destination');
    await expect(main.locator(`[value="${target}"]`)).toHaveCount(0);
    await main.getByRole('button', { name: 'Rivedi trasferimento' }).click();
    await expect(main.getByRole('heading', { name: 'Controlla i dati' })).toBeFocused();
    expect(
      (await db`select id from transactions where member_transfer_recipient_id=${targetOwner}`)
        .length
    ).toBe(0);
    await main.getByRole('button', { name: 'Conferma registrazione' }).click();
    await expect(main.getByText(/Trasferimento di .*1,25.* registrato/)).toBeVisible();
    const [row] =
      await db`select id, amount::text from transactions where member_transfer_recipient_id=${targetOwner}`;
    expect(row?.amount).toBe('1.25');
    const [balances] = await db`select
      (select balance::text from accounts where id=${source}) as debit,
      (select balance::text from accounts where id=${target}) as credit`;
    expect(balances).toEqual({ debit: '-1.25', credit: '1.25' });
    await main.getByLabel('Conto di ricezione').selectOption({ label: 'E2E Transfer Source' });
    await main.getByRole('button', { name: 'Abilita su questo conto' }).click();
    const revoke = main.getByRole('button', { name: 'Disabilita ricezione' });
    await expect(revoke).toBeVisible();
    await revoke.click();
    await expect(revoke).toHaveCount(0);
    await expect(main.getByText('Ricezione disabilitata.').first()).toBeVisible();
  } finally {
    await db.end();
  }
});
