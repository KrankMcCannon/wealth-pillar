import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReportsHero } from './reports-hero';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@/features/reports/hooks/use-format-currency', () => ({
  useFormatCurrency: () => ({ format: (n: number) => `€${n}` }),
}));

describe('ReportsHero', () => {
  it('shows income minus expenses as net flow', () => {
    render(<ReportsHero netFlow={60} income={100} expenses={40} />);

    expect(screen.getByRole('heading', { name: 'netFlow' })).toBeTruthy();
    expect(screen.getByText('+€100')).toHaveClass('text-income');
    expect(screen.getByText('€-40')).toHaveClass('text-expense');
    expect(screen.getByText('€60')).not.toHaveClass('text-income');
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
    expect(screen.queryByText('movedToSavings')).toBeNull();
    expect(screen.queryByText('title')).toBeNull();
  });

  it('does not style zero as a movement', () => {
    render(<ReportsHero netFlow={-20} income={0} expenses={20} />);

    expect(screen.getByText('€0')).toHaveClass('text-foreground');
    expect(screen.queryByText('+€0')).not.toBeInTheDocument();
  });
});
