import { expect, it, vi } from 'vitest';
import { resolveTransactionsTab, selectTransactionsPane } from './transactions-tab';

it('loads only the chosen panel and defaults invalid values to recorded transactions', () => {
  const Transactions = vi.fn(() => 'recorded');
  const Recurrent = vi.fn(() => 'recurring');
  expect(
    selectTransactionsPane(resolveTransactionsTab('Recurrent'), { Transactions, Recurrent })
  ).toBe('recurring');
  expect(Transactions).not.toHaveBeenCalled();
  expect(Recurrent).toHaveBeenCalledOnce();
  Recurrent.mockClear();
  expect(
    selectTransactionsPane(resolveTransactionsTab(['Recurrent']), { Transactions, Recurrent })
  ).toBe('recorded');
  expect(Recurrent).not.toHaveBeenCalled();
});
