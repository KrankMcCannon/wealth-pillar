import { describe, expect, it } from 'vitest';
import { EXCLUDED_IMPORT_PRODUCT, resolveImportAccount } from './import-mapping';

describe('import file account mapping', () => {
  const accounts = [
    { id: 'alice-cash', user_ids: ['alice'] },
    { id: 'alice-second', user_ids: ['alice'] },
    { id: 'bob-cash', user_ids: ['bob'] },
    { id: 'shared', user_ids: ['alice', 'bob'] },
  ];
  it('accepts an explicitly chosen eligible account, including shared and non-default accounts', () => {
    expect(resolveImportAccount(accounts, 'alice', 'alice-second')).toBe('mapped');
    expect(resolveImportAccount(accounts, 'bob', 'shared')).toBe('mapped');
  });
  it('rejects stale, mismatched and missing selections rather than defaulting or treating them as excluded', () => {
    expect(resolveImportAccount(accounts, 'bob', 'alice-cash')).toBe('unassigned');
    expect(resolveImportAccount(accounts, 'alice', 'deleted')).toBe('unassigned');
    expect(resolveImportAccount(accounts, 'alice', undefined)).toBe('unassigned');
    expect(resolveImportAccount(accounts, undefined, 'shared')).toBe('unassigned');
  });
  it('requires explicit exclusion', () => {
    expect(resolveImportAccount(accounts, undefined, EXCLUDED_IMPORT_PRODUCT)).toBe('excluded');
  });
});
