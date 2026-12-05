import { parseReturnTo, withReturnTo } from '@/lib/navigation/return-to';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function accountsPerspectiveHref(userId: string | undefined) {
  return userId && uuid.test(userId) ? `/accounts?user=${encodeURIComponent(userId)}` : '/accounts';
}

export function accountsInvestmentsHref(selectedUserId: string | undefined, homeReturnTo?: string) {
  const accountHref = accountsPerspectiveHref(selectedUserId);
  const from = homeReturnTo ? withReturnTo(accountHref, homeReturnTo) : accountHref;
  const query = new URL(accountHref, 'http://local.test').search;
  const path = `/investments${query}`;

  return from === '/accounts' ? path : withReturnTo(path, from);
}

/** Restore only an Accounts list perspective; never route to a URL from arbitrary input. */
export function parseAccountsReturnTo(params: Pick<URLSearchParams, 'get'>): string | undefined {
  const href = parseReturnTo(params);
  if (!href) return undefined;
  const [pathname, query] = href.split('?', 2);
  if (pathname !== '/accounts') return undefined;
  const accountParams = new URLSearchParams(query);
  const accounts = accountsPerspectiveHref(accountParams.get('user') ?? undefined);
  const home = parseReturnTo(accountParams);
  if (!home) return accounts;
  const [homePathname, homeQuery] = home.split('?', 2);
  if (homePathname !== '/home') return accounts;
  const homeUser = new URLSearchParams(homeQuery).get('user');
  const homeHref =
    homeUser && uuid.test(homeUser) ? `/home?user=${encodeURIComponent(homeUser)}` : '/home';
  return withReturnTo(accounts, homeHref);
}
