import { describe, expect, it } from 'vitest';
import { resolveScopedDraftAccount } from './default-account-id';

const accounts = [{ id: 'default' }, { id: 'manual' }];
const users = [{ id: 'owner', default_account_id: 'default' }];

describe('resolveScopedDraftAccount', () => {
  it('preserves a manually selected eligible account after owners or options change', () => {
    expect(resolveScopedDraftAccount('manual', ['owner'], accounts, users)).toBe('manual');
    expect(resolveScopedDraftAccount('manual', ['owner', 'other'], accounts, users)).toBe('manual');
  });

  it('offers the preferred eligible account to a new draft', () => {
    expect(resolveScopedDraftAccount('', ['owner'], accounts, users)).toBe('default');
  });

  it('replaces an invalid account only with another eligible one', () => {
    expect(resolveScopedDraftAccount('removed', ['owner'], [{ id: 'manual' }], users)).toBe(
      'manual'
    );
  });

  it('does not silently select a different owner or select an account without owners', () => {
    expect(resolveScopedDraftAccount('removed', ['owner'], [], users)).toBe('');
    expect(resolveScopedDraftAccount('manual', [], accounts, users)).toBe('');
  });
});
