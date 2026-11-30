import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CategoryPickerList } from './category-picker';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));

vi.mock('@/components/ui/category-badge', () => ({
  CategoryBadge: ({ categoryKey }: { categoryKey: string }) => (
    <span aria-hidden>{categoryKey}</span>
  ),
}));

describe('CategoryPickerList disabled categories', () => {
  const options = [
    { value: 'food', label: 'Food', description: 'Already assigned to: Groceries', disabled: true },
    { value: 'travel', label: 'Travel' },
  ];

  it('explains and disables categories assigned to another budget', () => {
    const onSelect = vi.fn();
    render(
      <CategoryPickerList
        id="budget-categories"
        options={options}
        value={[]}
        onSelect={onSelect}
        label="Categories"
        multiple
      />
    );

    const food = screen.getByRole('option', { name: /Food.*Already assigned to: Groceries/ });
    expect(food).toBeDisabled();
    fireEvent.click(food);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('moves keyboard focus to the next enabled category', () => {
    render(
      <CategoryPickerList
        id="budget-categories"
        options={options}
        value={[]}
        onSelect={vi.fn()}
        label="Categories"
        multiple
      />
    );

    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'Travel' })).toHaveFocus();
  });
});
