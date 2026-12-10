import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Budget } from '@/lib/types';
import { BudgetDefinitionsSection } from './budget-definitions-section';

vi.mock('next-intl', () => ({
  useLocale: () => 'it',
  useTranslations: () => (key: string, values?: { name?: string }) =>
    values?.name ? `${key} ${values.name}` : key,
}));

vi.mock('@/components/ui/primitives/amount', () => ({
  Amount: ({ children }: { children: number }) => <span>{children}</span>,
}));

const budget: Budget = {
  id: 'budget-1',
  description: 'Spesa',
  amount: 200,
  type: 'monthly',
  icon: null,
  categories: ['food'],
  user_id: 'user-1',
  group_id: 'group-1',
  created_at: '',
  updated_at: '',
};

describe('BudgetDefinitionsSection', () => {
  it('exposes saved definitions and their existing edit flow without cycle amounts', () => {
    const onCreate = vi.fn();
    const onEdit = vi.fn();
    render(<BudgetDefinitionsSection budgets={[budget]} onCreate={onCreate} onEdit={onEdit} />);

    expect(screen.getByText('Spesa')).toBeVisible();
    expect(screen.getByText('200')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'editSavedDefinition Spesa' }));
    expect(onEdit).toHaveBeenCalledWith('budget-1');
    fireEvent.click(screen.getByRole('button', { name: 'emptyState.createButton' }));
    expect(onCreate).toHaveBeenCalledOnce();
  });
});
