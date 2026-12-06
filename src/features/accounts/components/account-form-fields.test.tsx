import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { expect, it, vi } from 'vitest';
import { AccountFormFields } from './account-form-fields';
import type { AccountFormData, AccountFormInput } from './account-form-schema';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@/i18n/routing', () => ({
  Link: 'a',
  usePathname: () => '/accounts',
  useRouter: () => ({ refresh: vi.fn() }),
}));

function Harness({ isEditMode = false }: { isEditMode?: boolean }) {
  const form = useForm<AccountFormInput, unknown, AccountFormData>({
    defaultValues: {
      name: 'Cash',
      type: 'cash',
      liquidity: 'spendable',
      user_ids: ['member'],
      isDefault: false,
    },
  });
  return (
    <AccountFormFields
      form={form}
      groupUsers={[]}
      currentUserId="member"
      shouldDisableUserField
      isSubmitting={false}
      isEditMode={isEditMode}
    />
  );
}

it('suggests a reserve for a new savings account without an explicit liquidity choice', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.click(screen.getByRole('radio', { name: 'accountTypes.savings' }));
  expect(screen.getByRole('radio', { name: 'fields.liquidity.reserve' })).toBeChecked();
});

it('preserves the liquidity of an existing account when its type changes', async () => {
  const user = userEvent.setup();
  render(<Harness isEditMode />);
  await user.click(screen.getByRole('radio', { name: 'accountTypes.savings' }));
  expect(screen.getByRole('radio', { name: 'fields.liquidity.spendable' })).toBeChecked();
});

it('does not replace a manually chosen liquidity when the type changes', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const reserve = screen.getByRole('radio', { name: 'fields.liquidity.reserve' });
  await user.click(reserve);
  await user.click(screen.getByRole('radio', { name: 'accountTypes.payroll' }));
  expect(reserve).toBeChecked();
});
