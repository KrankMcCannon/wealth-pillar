import { describe, expect, it } from 'vitest';
import { resolveTransactionDestination } from './transaction-destination';

describe('final transaction destination', () => {
  it('clears stale destinations for income and expense', () => {
    expect(resolveTransactionDestination('income', 'a', 'b')).toBeNull();
    expect(resolveTransactionDestination('expense', 'a', 'b')).toBeNull();
  });
  it('requires a distinct destination for transfers', () => {
    expect(() => resolveTransactionDestination('transfer', 'a', null)).toThrow();
    expect(() => resolveTransactionDestination('transfer', 'a', 'a')).toThrow();
    expect(resolveTransactionDestination('transfer', 'a', 'b')).toBe('b');
  });
});
