import { describe, expect, it } from 'vitest';
import { createAccountFormSchema } from './account-form-schema';

const schema = createAccountFormSchema('Name required', 'User required');

it('allows recovery of an account with no visible members when a successor is selected', () => {
  const input = {
    name: 'Account',
    type: 'cash',
    liquidity: 'spendable',
    user_ids: [],
    isDefault: false,
  };
  expect(schema.safeParse(input).success).toBe(false);
  expect(schema.safeParse({ ...input, recoveryManagerId: 'successor' }).success).toBe(true);
});
const raw = {
  name: '  Test account  ',
  type: 'savings',
  liquidity: 'spendable',
  user_ids: ['owner'],
} as const;

describe('account form validation', () => {
  it.each([undefined, false, true])('normalizes default %s into a boolean', (isDefault) => {
    const input = { ...raw, user_ids: [...raw.user_ids] };
    expect(schema.parse(isDefault === undefined ? input : { ...input, isDefault })).toEqual({
      ...input,
      name: 'Test account',
      isDefault: isDefault ?? false,
    });
  });

  it('rejects whitespace-only names and values other than boolean/omitted', () => {
    expect(schema.safeParse({ ...raw, name: '   ' }).success).toBe(false);
    expect(schema.safeParse({ ...raw, isDefault: 'false' }).success).toBe(false);
  });
});
