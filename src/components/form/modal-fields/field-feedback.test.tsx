import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { expect, it, vi } from 'vitest';
import { ModalAmountField } from './modal-amount-field';
import { ModalCategoryField } from './modal-category-field';
import { ModalDateField } from './modal-date-field';
import { ModalSelectField } from './modal-select-field';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));

function Harness({
  target,
  onSave,
}: {
  target: 'amount' | 'account' | 'category' | 'date';
  onSave: (values: { value: string }) => void;
}) {
  const form = useForm({
    defaultValues: { value: target === 'amount' ? '' : 'checking' },
    resolver: zodResolver(
      z.object({
        value: z.string().refine((value) => value === 'accepted', 'Choose a different value'),
      })
    ),
  });
  const control = form.control;
  return (
    <form onSubmit={form.handleSubmit(onSave)}>
      {target === 'amount' ? (
        <ModalAmountField control={control} name="value" label="Amount" inputCurrency="EUR" />
      ) : target === 'date' ? (
        <ModalDateField control={control} name="value" label="Date" />
      ) : target === 'category' ? (
        <ModalCategoryField control={control} name="value" label="Category" categories={[]} />
      ) : (
        <ModalSelectField
          control={control}
          name="value"
          label="Account"
          options={[{ value: 'checking', label: 'Checking' }]}
          hint="Only your accounts are listed"
        />
      )}
      <button type="submit">Save</button>
    </form>
  );
}

it.each([
  ['amount', 'Amount', 'textbox'],
  ['account', 'Account', 'combobox'],
  ['category', 'Category', 'combobox'],
  ['date', /Date/, 'button'],
] as const)(
  'associates the %s error with and focuses the actual control',
  async (target, name, role) => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<Harness target={target} onSave={onSave} />);
    const field = screen.getByRole(role, { name });
    expect(field).not.toHaveAttribute('aria-invalid');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a different value');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveAccessibleDescription(
      target === 'account'
        ? 'Only your accounts are listed Choose a different value'
        : 'Choose a different value'
    );
    expect(onSave).not.toHaveBeenCalled();
  }
);

it('keeps the submitted date locked until the command settles', async () => {
  const user = userEvent.setup();
  const completion = Promise.withResolvers<void>();
  const onSave = vi.fn((_values: { date: string }) => completion.promise);
  function PendingDateForm() {
    const form = useForm({ defaultValues: { date: '2026-12-01' } });
    return (
      <form onSubmit={form.handleSubmit(onSave)}>
        <ModalDateField control={form.control} name="date" label="Booking date" />
        <button type="submit">Save date</button>
      </form>
    );
  }
  render(<PendingDateForm />);
  const date = screen.getByRole('button', { name: /Booking date/ });
  expect(date).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'Save date' }));
  expect(onSave.mock.calls[0]?.[0]).toEqual({ date: '2026-12-01' });
  expect(date).toBeDisabled();
  await user.click(date);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  completion.resolve();
  await waitFor(() => expect(date).toBeEnabled());
  await user.click(date);
  expect(screen.getByRole('dialog', { name: 'Booking date' })).toBeVisible();
});
