export const RETURN_TO_PARAM = 'from';

export function isSafeInternalPath(value: string): boolean {
  return (
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\') &&
    !value.includes('://')
  );
}

export function parseReturnTo(searchParams: Pick<URLSearchParams, 'get'>): string | undefined {
  const raw = searchParams.get(RETURN_TO_PARAM);
  if (!raw) return undefined;
  return isSafeInternalPath(raw) ? raw : undefined;
}

export function withReturnTo(href: string, from: string): string {
  if (!isSafeInternalPath(from)) return href;
  const url = new URL(href, 'http://local.test');
  url.searchParams.set(RETURN_TO_PARAM, from);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function pathWithoutReturnTo(pathname: string, search: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  params.delete(RETURN_TO_PARAM);
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/** Only return from a Home drill-in to Home itself, preserving its authorized user filter. */
export function parseHomeReturnTo(searchParams: Pick<URLSearchParams, 'get'>): string | undefined {
  const href = parseReturnTo(searchParams);
  if (!href || (href !== '/home' && !href.startsWith('/home?'))) return undefined;
  const user = new URL(href, 'http://local.test').searchParams.get('user');
  return user ? `/home?user=${encodeURIComponent(user)}` : '/home';
}

/** Only Budget and Budget History are accepted as return paths for a cycle drill-in. */
export function parseBudgetCycleReturnTo(value: string | null) {
  const href = parseReturnTo({ get: () => value });
  if (!href) return undefined;
  const { pathname, searchParams } = new URL(href, 'http://local.test');
  if (pathname === '/budgets/history') {
    const params = new URLSearchParams();
    for (const key of ['user', 'before']) {
      const field = searchParams.get(key);
      if (field && field.length < 160) params.set(key, field);
    }
    return `${pathname}${params.size ? '?' + params : ''}`;
  }
  return /^\/budgets\/[a-f0-9-]{36}$/i.test(pathname) ? pathname : undefined;
}

/** Only first-level report projections are accepted as drill-down return paths. */
export function parseReportsReturnTo(searchParams: Pick<URLSearchParams, 'get'>) {
  const href = parseReturnTo(searchParams);
  return href && /^\/reports(?:\/(?:comparison|categories|cycles))?(?:\?|$)/.test(href)
    ? href
    : undefined;
}
