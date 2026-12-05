import { describe, expect, it } from 'vitest';
import { accountsInvestmentsHref, parseAccountsReturnTo } from './accounts-return';

const user = '4c9d10ed-eca8-4aeb-8bc0-a8a947e918b1';

describe('Accounts ↔ Investments perspective', () => {
  it('carries the same member through both directions and keeps an earlier Home link', () => {
    const investments = new URL(
      accountsInvestmentsHref(user, `/home?user=${user}`),
      'http://local'
    );
    expect(investments.pathname).toBe('/investments');
    expect(investments.searchParams.get('user')).toBe(user);
    const accounts = new URL(parseAccountsReturnTo(investments.searchParams)!, 'http://local');
    expect(accounts.pathname).toBe('/accounts');
    expect(accounts.searchParams.get('user')).toBe(user);
    expect(accounts.searchParams.get('from')).toBe(`/home?user=${user}`);
  });

  it('does not interpret an unrelated path, hostile query or invalid member as a route', () => {
    expect(
      parseAccountsReturnTo(new URLSearchParams({ from: '/settings?anything=1' }))
    ).toBeUndefined();
    expect(accountsInvestmentsHref('not-a-user')).toBe('/investments');
    expect(parseAccountsReturnTo(new URLSearchParams({ from: '/\n/[/accounts' }))).toBeUndefined();
    expect(
      parseAccountsReturnTo(new URLSearchParams({ from: '/accounts?user=invalid&modal=account' }))
    ).toBe('/accounts');
  });
});
