import { expect, it } from 'vitest';
import type { useTranslations } from 'next-intl';
import { createTransactionFormSchema } from './transaction-form-schema';

const t = ((key: string) => key) as ReturnType<typeof useTranslations>;
const input = {
  description: '  Grocery  ',
  amount: '125,50',
  type: 'expense',
  category: 'food',
  user_id: 'owner',
  account_id: 'account',
  date: '2026-03-29',
};
const schema = createTransactionFormSchema(t);

it('trims a valid label without changing the amount the user entered', () => {
  expect(schema.parse(input)).toMatchObject({ description: 'Grocery', amount: '125,50' });
});

it.each([
  { description: '   ' },
  { description: ' b ' },
  { amount: '0' },
  { date: '2026-02-31' },
  { type: 'transfer', to_account_id: 'account' },
])('rejects invalid transaction input %j', (invalid) => {
  expect(schema.safeParse({ ...input, ...invalid }).success).toBe(false);
});
