import { describe, expect, it } from 'vitest';
import { defaultFiltersState } from './filter-helpers';
import {
  getLedgerAccountOrigin,
  hasLedgerFiltersToReset,
  resetLedgerFilters,
  resetLedgerAdvancedFilters,
} from './ledger-origin';

const accountId = 'c0d8cfc0-9edf-4994-83a8-facff6aaa3cd';
const user = '8a955183-4747-49b0-8ff1-01f570b8b753';
const accounts = { [accountId]: 'Reserve account' };
const expectedHref = `/accounts/${accountId}?user=${user}`;
const params = new URLSearchParams({ from: `${expectedHref}&modal=account` });

describe('ledger entered from a visible account', () => {
  it('preserves the account and selected member destination without copying unrelated state', () => {
    const account = getLedgerAccountOrigin(params, accountId, accounts);
    expect(account).toEqual({ id: accountId, name: 'Reserve account', href: expectedHref });
    const filtered = { ...defaultFiltersState, accountId, searchQuery: 'nothing' };
    expect(hasLedgerFiltersToReset(filtered, account)).toBe(true);
    const reset = resetLedgerFilters(filtered, account);
    expect(reset).toEqual({ ...defaultFiltersState, accountId });
    expect(hasLedgerFiltersToReset(reset, account)).toBe(false);
  });

  it('keeps only a verified drill-in when resetting budget restrictions', () => {
    const origin = getLedgerAccountOrigin(params, accountId, accounts);
    const filters = {
      ...defaultFiltersState,
      accountId,
      type: 'expense' as const,
      searchQuery: 'rent',
      dateRange: 'month' as const,
      categoryKeys: ['food'],
      budgetId: 'old-budget',
    };
    expect(resetLedgerAdvancedFilters(filters, origin)).toEqual({
      ...defaultFiltersState,
      accountId,
      type: 'expense',
      searchQuery: 'rent',
      startDate: null,
      endDate: null,
    });
    expect(resetLedgerAdvancedFilters(filters).accountId).toBe('all');
  });

  it('treats a manually selected account as an ordinary filter and ignores hidden or mismatched origins', () => {
    const manuallyFiltered = { ...defaultFiltersState, accountId };
    expect(getLedgerAccountOrigin(new URLSearchParams(), accountId, accounts)).toBeUndefined();
    expect(getLedgerAccountOrigin(params, accountId, {})).toBeUndefined();
    expect(getLedgerAccountOrigin(params, user, accounts)).toBeUndefined();
    expect(resetLedgerFilters(manuallyFiltered)).toEqual(defaultFiltersState);
  });
});
