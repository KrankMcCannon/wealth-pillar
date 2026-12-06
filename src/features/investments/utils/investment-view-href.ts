import { parseAccountsReturnTo } from '@/features/accounts/utils/accounts-return';
import type { InvestmentPageView } from '@/server/use-cases/pages/investments-page.use-case';

export function investmentViewHref(
  view: InvestmentPageView,
  search: Pick<URLSearchParams, 'get'>,
  userScope: string,
  isGroupAdmin: boolean
): string {
  const params = new URLSearchParams();
  if (isGroupAdmin && userScope !== 'all') params.set('user', userScope);
  const index = search.get('index')?.trim().toUpperCase();
  if (index && index.length <= 64) params.set('index', index);
  const origin = parseAccountsReturnTo(search);
  if (origin) params.set('from', origin);
  return `/investments${view === 'analysis' ? '/analysis' : ''}${params.size ? `?${params}` : ''}`;
}
