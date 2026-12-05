import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BudgetSection } from './budget-section';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

describe('Home budget card', () => {
  it('shows the envelope, signed overrun, owner and direct details', () => {
    render(
      <BudgetSection
        rows={[
          {
            id: 'b1',
            description: 'Food',
            ownerName: 'Alex',
            remaining: -12,
            percentage: 112,
            periodEnd: '2026-12-10',
          },
        ]}
        allHref="/budgets?user=u1"
        showOwners
        detailHref={(id) => `/budgets/${id}`}
      />
    );
    expect(screen.getByRole('link', { name: /Food.*Alex.*budgetOverLabel/ })).toHaveAttribute(
      'href',
      '/budgets/b1'
    );
    expect(screen.getByRole('link', { name: 'budgetViewAll' })).toHaveAttribute(
      'href',
      '/budgets?user=u1'
    );
  });

  it('shows a real empty state without fabricating a cycle', () => {
    render(<BudgetSection rows={[]} allHref="/budgets" showOwners={false} detailHref={String} />);
    expect(screen.getByText('budgetEmpty')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});
