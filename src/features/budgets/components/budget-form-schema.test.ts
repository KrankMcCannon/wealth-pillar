import { expect, it } from 'vitest';
import type { useTranslations } from 'next-intl';
import { createBudgetFormSchema } from './budget-form-schema';

const t = ((key: string) => key) as ReturnType<typeof useTranslations>;
const input = {
  description: '  Groceries  ',
  amount: '80,50',
  categories: ['groceries'],
  user_id: 'member',
  type: 'monthly',
};
const schema = createBudgetFormSchema(t);

it('trims a valid label and accepts the displayed decimal separator', () => {
  expect(schema.parse(input)).toMatchObject({ description: 'Groceries', amount: '80,50' });
});

it.each([{ description: '  ' }, { description: ' X ' }, { categories: [] }, { amount: '0' }])(
  'rejects invalid budget input %j',
  (invalid) => {
    expect(schema.safeParse({ ...input, ...invalid }).success).toBe(false);
  }
);
