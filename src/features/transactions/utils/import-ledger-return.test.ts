import { describe, expect, it } from 'vitest';
import { importLedgerHref, importLedgerReturn } from './import-ledger-return';

describe('import ledger navigation', () => {
  const account = '00000000-0000-4000-8000-000000000001';
  const user = '00000000-0000-4000-8000-000000000002';

  it('round-trips the ledger filters and an account-specific return without reopening dialogs', () => {
    const params = new URLSearchParams({
      q: 'caffè & pranzo?',
      type: 'expense',
      account,
      user,
      from: `/accounts/${account}?user=${user}`,
      modal: 'import',
      edit: 'old',
      tab: 'Recurrent',
    });
    const target = new URL(importLedgerHref(params.toString()), 'https://test.local');
    expect(target.pathname).toBe('/transactions/import');
    const back = new URL(
      importLedgerReturn(target.searchParams.get('ledger') ?? undefined),
      target.origin
    );
    expect(back.pathname).toBe('/transactions');
    expect(back.searchParams.get('user')).toBe(user);
    expect(back.searchParams.get('q')).toBe('caffè & pranzo?');
    expect(back.searchParams.get('type')).toBe('expense');
    expect(back.searchParams.get('from')).toBe(`/accounts/${account}?user=${user}`);
    expect(back.searchParams.has('modal')).toBe(false);
    expect(back.searchParams.has('edit')).toBe(false);
    expect(back.searchParams.has('tab')).toBe(false);
  });

  it.each([
    undefined,
    '//elsewhere.test/transactions',
    '/transactions/import',
    '/transactions%2f..%2fsettings',
    '/accounts',
    '/transactions?from=%2F%2Felsewhere.test',
    '/transactions?from=%2Faccounts%2Ffake',
    `/transactions?q=${'x'.repeat(4096)}`,
  ])('falls back to the ledger for %s', (value) => {
    expect(importLedgerReturn(value)).toBe('/transactions');
  });

  it('does not pin an account backlink referring to a different account', () => {
    const input = new URLSearchParams({ account, from: `/accounts/${user}` });
    expect(importLedgerReturn(`/transactions?${input}`)).toBe(`/transactions?account=${account}`);
    expect(importLedgerHref('')).toBe('/transactions/import');
  });
});
