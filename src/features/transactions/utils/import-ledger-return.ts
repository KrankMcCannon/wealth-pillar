import { isSafeInternalPath } from '@/lib/navigation/return-to';

const ledgerPath = '/transactions';
const importPath = '/transactions/import';
const ledgerParams = [
  'user',
  'q',
  'type',
  'dateRange',
  'startDate',
  'endDate',
  'account',
  'category',
  'categories',
  'budget',
  'reserve',
] as const;
const accountPath = /^\/accounts\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function importLedgerReturn(value: string | undefined) {
  if (!value || value.length > 4096 || !isSafeInternalPath(value)) return ledgerPath;
  const [pathname, query] = value.split('?', 2);
  if (pathname !== ledgerPath || query === undefined) return ledgerPath;

  const input = new URLSearchParams(query);
  const output = new URLSearchParams();
  for (const key of ledgerParams) {
    const field = input.get(key);
    if (field && field.length <= 2048) output.set(key, field);
  }

  const from = input.get('from');
  if (from && isSafeInternalPath(from)) {
    const [path, search] = from.split('?', 2);
    if (path && accountPath.test(path) && path === `/accounts/${output.get('account')}`) {
      const user = new URLSearchParams(search).get('user');
      output.set(
        'from',
        user && user.length === 36 ? `${path}?user=${encodeURIComponent(user)}` : path
      );
    }
  }

  const href = output.size ? `${ledgerPath}?${output}` : ledgerPath;
  return href.length <= 4096 ? href : ledgerPath;
}

export function importLedgerHref(search: string) {
  const back = importLedgerReturn(`${ledgerPath}?${search}`);
  return back === ledgerPath
    ? importPath
    : `${importPath}?${new URLSearchParams({ ledger: back })}`;
}
