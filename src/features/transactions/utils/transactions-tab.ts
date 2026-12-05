export type TransactionsTab = 'Transactions' | 'Recurrent';

export function resolveTransactionsTab(value: string | string[] | undefined): TransactionsTab {
  return value === 'Recurrent' ? 'Recurrent' : 'Transactions';
}

/** Lazy dispatch is the request boundary. The inactive callback must not run. */
export function selectTransactionsPane<T>(
  tab: TransactionsTab,
  panes: Readonly<Record<TransactionsTab, () => T>>
): T {
  return panes[tab]();
}
