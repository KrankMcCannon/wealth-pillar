import { parseReturnTo } from '@/lib/navigation/return-to';
import type { TransactionFiltersState } from '@/server/use-cases/transactions/transaction.logic';
import { clearAdvancedFilters, clearAllFilters, getActiveFiltersCount } from './filter-helpers';

export type LedgerAccountOrigin = Readonly<{ id: string; name: string; href: string }>;

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/** Account context exists only if a real, visible account matches the drill-in URL. */
export function getLedgerAccountOrigin(
  params: Pick<URLSearchParams, 'get'>,
  accountId: string | undefined,
  accountNames: Readonly<Record<string, string>>
): LedgerAccountOrigin | undefined {
  if (!accountId || !uuid.test(accountId)) return undefined;
  const name = accountNames[accountId];
  const from = parseReturnTo(params);
  if (!name || !from) return undefined;
  const pathname = `/accounts/${accountId}`;
  const [returnPath, query] = from.split('?', 2);
  if (returnPath !== pathname) return undefined;
  const user = new URLSearchParams(query).get('user');
  const href = user && uuid.test(user) ? `${pathname}?user=${encodeURIComponent(user)}` : pathname;
  return { id: accountId, name, href };
}

export function hasLedgerFiltersToReset(
  filters: TransactionFiltersState,
  accountOrigin?: LedgerAccountOrigin
) {
  return getActiveFiltersCount(filters) > Number(Boolean(accountOrigin));
}

export function resetLedgerFilters(
  filters: TransactionFiltersState,
  accountOrigin?: LedgerAccountOrigin
) {
  const reset = clearAllFilters(filters);
  return accountOrigin ? { ...reset, accountId: accountOrigin.id } : reset;
}

/** Advanced reset keeps a real account drill-in, independently of the visible draft. */
export function resetLedgerAdvancedFilters(
  filters: TransactionFiltersState,
  accountOrigin?: LedgerAccountOrigin
) {
  const reset = clearAdvancedFilters(filters);
  return accountOrigin ? { ...reset, accountId: accountOrigin.id } : reset;
}
