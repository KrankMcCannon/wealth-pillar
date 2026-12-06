import { describe, expect, it } from 'vitest';
import type { Transaction } from '@/lib/types';
import { transactionRowPresentation } from './transaction-row-presentation';

const transfer: Transaction = {
  id: 'row',
  description: 'Reserve',
  amount: 12.5,
  type: 'transfer',
  category: 'transfer',
  date: '2026-10-12',
  created_at: '2026-10-12',
  updated_at: '2026-10-12',
  user_id: 'u1',
  account_id: 'checking',
  to_account_id: 'reserve',
};

describe('transactionRowPresentation', () => {
  it('does not make account transfers look like group income', () => {
    expect(transactionRowPresentation(transfer)).toEqual({
      isMemberTransfer: false,
      signedAmount: 12.5,
      prefix: '↔',
      tone: 'neutral',
    });
    expect(transactionRowPresentation(transfer, 'all').prefix).toBe('↔');
    expect(transactionRowPresentation(transfer, 'checking')).toMatchObject({
      signedAmount: -12.5,
      prefix: null,
    });
    expect(transactionRowPresentation(transfer, 'reserve')).toMatchObject({
      signedAmount: 12.5,
      prefix: '+',
    });
  });
  it('shows only the direction carried by the authorized member leg', () => {
    expect(transactionRowPresentation({ ...transfer, member_transfer_direction: 'sent' })).toEqual({
      isMemberTransfer: true,
      signedAmount: -12.5,
      prefix: null,
      tone: 'neutral',
    });
    expect(
      transactionRowPresentation({ ...transfer, member_transfer_direction: 'received' })
    ).toEqual({ isMemberTransfer: true, signedAmount: 12.5, prefix: '+', tone: 'neutral' });
    expect(transactionRowPresentation({ ...transfer, member_transfer_recipient_id: 'u2' })).toEqual(
      { isMemberTransfer: true, signedAmount: 12.5, prefix: '↔', tone: 'neutral' }
    );
  });
  it('retains the ledger meaning for income, expenses and zero', () => {
    expect(transactionRowPresentation({ ...transfer, type: 'expense' })).toMatchObject({
      signedAmount: -12.5,
      prefix: null,
      tone: 'expense',
    });
    expect(transactionRowPresentation({ ...transfer, type: 'income' })).toMatchObject({
      signedAmount: 12.5,
      prefix: '+',
      tone: 'income',
    });
    expect(transactionRowPresentation({ ...transfer, type: 'income', amount: 0 })).toMatchObject({
      signedAmount: 0,
      prefix: null,
    });
  });
});
