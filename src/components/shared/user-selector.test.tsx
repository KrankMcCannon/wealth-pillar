import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import UserSelector from './user-selector';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { name?: string }) => values?.name ?? key,
}));

vi.mock('@/hooks', () => ({
  useUserFilter: () => ({ selectedGroupFilter: 'all', setSelectedGroupFilter: vi.fn() }),
}));

it('moves keyboard focus and the selected scope to the edges of the shared people rail', () => {
  function ControlledSelector() {
    const [selected, setSelected] = useState('all');
    return (
      <UserSelector
        currentUser={{ role: 'admin' }}
        users={[
          { id: 'alice', name: 'Alice' },
          { id: 'bob', name: 'Bob' },
        ]}
        value={selected}
        onChange={setSelected}
      />
    );
  }
  render(<ControlledSelector />);
  const first = screen.getByRole('radio', { name: 'all' });
  const last = screen.getByRole('radio', { name: 'Bob' });
  const scrollFirst = vi.fn();
  const scrollLast = vi.fn();
  Object.defineProperty(first, 'scrollIntoView', { value: scrollFirst });
  Object.defineProperty(last, 'scrollIntoView', { value: scrollLast });

  first.focus();
  expect(first).toHaveAttribute('aria-checked', 'true');
  fireEvent.keyDown(first, { key: 'End' });
  expect(last).toHaveFocus();
  expect(last).toHaveAttribute('aria-checked', 'true');
  expect(first).toHaveAttribute('aria-checked', 'false');
  expect(scrollLast).toHaveBeenCalledWith({
    block: 'nearest',
    inline: 'nearest',
    behavior: 'instant',
  });
  fireEvent.keyDown(last, { key: 'Home' });
  expect(first).toHaveFocus();
  expect(scrollFirst).toHaveBeenCalledTimes(1);
});
