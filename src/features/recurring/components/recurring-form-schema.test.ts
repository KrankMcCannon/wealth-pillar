import { expect, it } from 'vitest';
import type { useTranslations } from 'next-intl';
import { createRecurringSchema } from './recurring-form-schema';

const t = ((key: string) => key) as ReturnType<typeof useTranslations>;
const input = {
  description: '  Rent  ',
  amount: '125,50',
  type: 'expense',
  category: 'housing',
  frequency: 'monthly',
  user_ids: ['owner'],
  account_id: 'account',
  start_date: '2026-03-29',
  end_date: '2026-03-29',
  due_day: '29',
};
const schema = createRecurringSchema(t);

it('normalizes labels, accepts localized amounts and compares calendar dates across the DST boundary', () => {
  expect(schema.parse(input)).toMatchObject({ description: 'Rent', amount: '125,50' });
  expect(schema.safeParse({ ...input, end_date: '' }).success).toBe(true);
});

it.each([
  { description: '   ' },
  { amount: '-1' },
  { end_date: '2026-03-28' },
  { start_date: '2026-02-31' },
  { end_date: '2026-02-31' },
])('rejects invalid recurring input %j', (invalid) => {
  expect(schema.safeParse({ ...input, ...invalid }).success).toBe(false);
});
