import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OnboardingWizard } from './onboarding-wizard';

const { submit } = vi.hoisted(() => ({ submit: vi.fn() }));
vi.mock('@/features/auth/hooks/use-onboarding-submission', () => ({
  useOnboardingSubmission: () => ({ submit }),
}));
vi.mock('@/i18n/routing', () => ({ Link: 'a', routing: { locales: ['it', 'en'] } }));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { index?: number }) =>
    values?.index ? key + ' ' + values.index : key,
}));

it('focuses and explains the exact invalid row, keeps drafts on Back, and completes with valid data', async () => {
  submit.mockResolvedValue({ ok: true });
  const click = userEvent.setup();
  render(<OnboardingWizard />);
  const group = screen.getByLabelText('fields.group.nameLabel');
  await click.click(screen.getByRole('button', { name: 'buttons.next' }));
  expect(group).toHaveFocus();
  expect(group).toHaveAccessibleDescription('errors.groupName');
  expect(submit).not.toHaveBeenCalled();

  await click.type(group, 'Famiglia{Enter}');
  expect(screen.getByRole('heading', { name: 'steps.accounts.title' })).toHaveFocus();
  await click.type(screen.getByLabelText('fields.accounts.nameLabel'), 'Conto principale');
  await click.click(screen.getByRole('button', { name: 'buttons.addAccount' }));
  await click.click(screen.getByRole('button', { name: 'buttons.confirm' }));
  const [first, second] = screen.getAllByLabelText('fields.accounts.nameLabel');
  expect(first).toHaveValue('Conto principale');
  expect(second).toHaveFocus();
  expect(second).toHaveAccessibleDescription('errors.accountName 2');
  expect(submit).not.toHaveBeenCalled();

  await click.click(screen.getByRole('button', { name: 'buttons.back' }));
  expect(screen.getByLabelText('fields.group.nameLabel')).toHaveValue('Famiglia');
  await click.click(screen.getByRole('button', { name: 'buttons.next' }));
  expect(screen.getAllByLabelText('fields.accounts.nameLabel')[0]).toHaveValue('Conto principale');
  await click.click(screen.getByRole('button', { name: 'fields.accounts.removeAccountAria 2' }));
  await click.click(screen.getByRole('button', { name: 'buttons.confirm' }));
  expect(submit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      group: { name: 'Famiglia', description: '' },
      accounts: [{ name: 'Conto principale', type: 'payroll', isDefault: true }],
    })
  );
  expect(screen.queryByRole('alert')).toBeNull();
});
