import type { DbExecutor } from '@/server/repositories/db-executor';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  applyCreatedTransactionBalances,
  applyTransactionBalanceAdjustments,
} from './transaction-balance';
import { TransactionsRepository } from '@/server/repositories/transactions.repository';

vi.mock('@/server/repositories/transactions.repository', () => ({
  TransactionsRepository: {
    updateAccountBalance: vi.fn(),
    updateAccountBalanceReturningState: vi.fn(),
    getAccountBalanceState: vi.fn(),
  },
}));

const executor = {} as DbExecutor;

describe('applyTransactionBalanceAdjustments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('credits income to the source account', async () => {
    await applyTransactionBalanceAdjustments(
      { amount: '50', type: 'income', account_id: 'a1', to_account_id: null },
      1,
      executor
    );
    expect(TransactionsRepository.updateAccountBalance).toHaveBeenCalledWith(
      'a1',
      BigInt(5000),
      executor
    );
  });

  it('debits expense from the source account', async () => {
    await applyTransactionBalanceAdjustments(
      { amount: 40, type: 'expense', account_id: 'a1', to_account_id: null },
      1,
      executor
    );
    expect(TransactionsRepository.updateAccountBalance).toHaveBeenCalledWith(
      'a1',
      BigInt(-4000),
      executor
    );
  });

  it('moves transfer amount between accounts', async () => {
    await applyTransactionBalanceAdjustments(
      { amount: 25, type: 'transfer', account_id: 'a1', to_account_id: 'a2' },
      1,
      executor
    );
    expect(TransactionsRepository.updateAccountBalance).toHaveBeenCalledWith(
      'a1',
      BigInt(-2500),
      executor
    );
    expect(TransactionsRepository.updateAccountBalance).toHaveBeenCalledWith(
      'a2',
      BigInt(2500),
      executor
    );
  });
});

describe('applyCreatedTransactionBalances', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('uses returned write state in stable lock order, without a second query', async () => {
    vi.mocked(TransactionsRepository.updateAccountBalanceReturningState)
      .mockResolvedValueOnce({ id: 'a', balance: '12.03', version: '9007199254740993' })
      .mockResolvedValueOnce({ id: 'z', balance: '5.97', version: '9' });

    await expect(
      applyCreatedTransactionBalances(
        { amount: '0.03', type: 'transfer', account_id: 'z', to_account_id: 'a' },
        executor
      )
    ).resolves.toEqual({
      accountBalances: { a: 12.03, z: 5.97 },
      accountBalanceVersions: { a: '9007199254740993', z: '9' },
    });
    expect(TransactionsRepository.updateAccountBalanceReturningState).toHaveBeenNthCalledWith(
      1,
      'a',
      BigInt(3),
      executor
    );
    expect(TransactionsRepository.updateAccountBalanceReturningState).toHaveBeenNthCalledWith(
      2,
      'z',
      BigInt(-3),
      executor
    );
    expect(TransactionsRepository.getAccountBalanceState).not.toHaveBeenCalled();
  });

  it('reads only a referenced, unchanged account without introducing a write', async () => {
    vi.mocked(TransactionsRepository.updateAccountBalanceReturningState).mockResolvedValueOnce({
      id: 'a',
      balance: '12.03',
      version: '2',
    });
    vi.mocked(TransactionsRepository.getAccountBalanceState).mockResolvedValueOnce({
      accountBalances: { z: 5.97 },
      accountBalanceVersions: { z: '8' },
    });

    await expect(
      applyCreatedTransactionBalances(
        { amount: '0.03', type: 'income', account_id: 'a', to_account_id: 'z' },
        executor
      )
    ).resolves.toEqual({
      accountBalances: { a: 12.03, z: 5.97 },
      accountBalanceVersions: { a: '2', z: '8' },
    });
    expect(TransactionsRepository.updateAccountBalanceReturningState).toHaveBeenCalledTimes(1);
    expect(TransactionsRepository.getAccountBalanceState).toHaveBeenCalledExactlyOnceWith(
      ['z'],
      executor
    );
  });

  it('preserves existing balances and revisions for a zero delta', async () => {
    vi.mocked(TransactionsRepository.getAccountBalanceState).mockResolvedValueOnce({
      accountBalances: { a: 2, b: 3 },
      accountBalanceVersions: { a: '4', b: '5' },
    });
    await expect(
      applyCreatedTransactionBalances(
        { amount: '0.00', type: 'transfer', account_id: 'a', to_account_id: 'b' },
        executor
      )
    ).resolves.toEqual({
      accountBalances: { a: 2, b: 3 },
      accountBalanceVersions: { a: '4', b: '5' },
    });
    expect(TransactionsRepository.updateAccountBalanceReturningState).not.toHaveBeenCalled();
    expect(TransactionsRepository.getAccountBalanceState).toHaveBeenCalledExactlyOnceWith(
      ['a', 'b'],
      executor
    );
  });
});
