import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BudgetPeriodHeader } from './budget-period-header';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));

function setup(periodStart: string | null, disabled = false, periodEnd: string | null = null) {
  const start = vi.fn();
  const close = vi.fn();
  const edit = vi.fn();
  render(
    <BudgetPeriodHeader
      periodStart={periodStart}
      periodEnd={periodEnd}
      disabled={disabled}
      onStartSalaryPeriod={start}
      onClosePeriod={close}
      onEditClosingDate={edit}
    />
  );
  return { trigger: screen.getByRole('button', { name: 'manageCycle' }), start, close, edit };
}

async function open(trigger: HTMLElement) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  return screen.findByRole('menu');
}

it('opens one named control and invokes all available actions', async () => {
  const { trigger, start, close, edit } = setup('2026-11-01');
  expect(screen.getAllByRole('button')).toEqual([trigger]);
  expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
  for (const [label, action] of [
    ['startSalaryPeriod', start],
    ['closePeriod', close],
    ['editClosingDate', edit],
  ] as const) {
    await open(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
    expect(action).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'));
  }
});

it.each([
  [null, null],
  ['2026-11-01', '2026-11-30'],
] as const)(
  'allows new and historical actions but not closing without an open cycle (%s, %s)',
  async (start, end) => {
    const { trigger } = setup(start, false, end);
    await open(trigger);
    expect(screen.getByRole('menuitem', { name: 'startSalaryPeriod' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'editClosingDate' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'closePeriod' })).not.toBeInTheDocument();
  }
);

it('disables the one trigger when actions are unavailable', () => {
  const { trigger, start, close, edit } = setup('2026-11-01', true);
  expect(trigger).toBeDisabled();
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(start).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(edit).not.toHaveBeenCalled();
});
