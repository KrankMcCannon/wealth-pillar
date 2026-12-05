import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TopExpensesRanking } from './top-expenses-ranking';
import type { TopExpenseRow } from './top-expenses-ranking';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) => {
    if (key === 'percentOfExpenses' && values && 'percent' in values) {
      return `${values.percent}% of spend`;
    }
    if (key === 'remainingCategories' && values && 'count' in values) {
      return `${values.count} more categories`;
    }
    return key;
  },
}));

vi.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('@/features/reports/hooks/use-format-currency', () => ({
  useFormatCurrency: () => ({ format: (n: number) => `€${n}` }),
}));

const food: TopExpenseRow = {
  id: 'uuid-food',
  key: 'food',
  name: 'Food',
  total: 40,
  color: '#00aa00',
};
const housing: TopExpenseRow = {
  id: 'uuid-housing',
  key: 'housing',
  name: 'Housing',
  total: 30,
  color: '#0000aa',
};
const transport: TopExpenseRow = {
  id: 'uuid-transport',
  key: 'transport',
  name: 'Transport',
  total: 20,
  color: '#aa0000',
};

describe('TopExpensesRanking', () => {
  it('keeps the expansion preference through period/member data changes and an empty context', () => {
    const extra = { ...food, id: 'extra', key: 'health', name: 'Health', total: 10 };
    const view = render(
      <TopExpensesRanking items={[food, housing, transport, extra]} periodExpenses={100} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'showAll' }));
    view.rerender(<TopExpensesRanking items={[]} periodExpenses={0} />);
    expect(screen.getByText('empty')).toBeInTheDocument();
    view.rerender(
      <TopExpensesRanking
        items={[food, housing, transport, { ...extra, total: 20 }]}
        periodExpenses={110}
      />
    );
    expect(screen.getByRole('button', { name: 'showLess' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByText('Health')).toBeInTheDocument();
    expect(screen.getAllByText('€-20')).toHaveLength(2);
  });

  it('expands the remaining categories with working drill-down links and can collapse again', () => {
    const extra = { ...food, id: 'extra', key: 'health', name: 'Health', total: 10 };
    render(
      <TopExpensesRanking
        items={[food, housing, transport, extra]}
        periodExpenses={100}
        hrefForCategory={(key) => `/transactions?category=${key}&startDate=2026-01-01`}
      />
    );
    const toggle = screen.getByRole('button', { name: 'showAll' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: /Health/ })).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByRole('link', { name: /Health/ })).toHaveAttribute(
      'href',
      '/transactions?category=health&startDate=2026-01-01'
    );
    fireEvent.click(screen.getByRole('button', { name: 'showLess' }));
    expect(screen.queryByRole('link', { name: /Health/ })).toBeNull();
  });

  it('renders the empty well when there are no expenses', () => {
    render(<TopExpensesRanking items={[]} periodExpenses={0} />);
    expect(screen.getByText('empty')).toBeTruthy();
  });

  it('keeps expense adjustments visible even when there are no attributable category rows', () => {
    render(<TopExpensesRanking items={[]} periodExpenses={100} />);
    expect(screen.getByTestId('reports-remaining-categories')).toHaveTextContent('€-100');
    expect(screen.queryByText('empty')).not.toBeInTheDocument();
  });

  it('shows static spending shares, not task progress or percentages of the max row', () => {
    render(<TopExpensesRanking items={[food, housing, transport]} periodExpenses={100} />);

    expect(screen.getByText('40% of spend')).toBeTruthy();
    expect(screen.getByText('30% of spend')).toBeTruthy();
    expect(screen.getByText('20% of spend')).toBeTruthy();
    expect(screen.queryByText('100% of spend')).toBeNull();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    const foodRow = screen.getByText('Food').closest('div')?.parentElement;
    const bar = foodRow?.querySelector('[aria-hidden="true"] > div[style*="width"]');
    expect(bar).toHaveStyle({ width: '40%' });
  });

  it('folds named rows after three into remaining categories', () => {
    const items: TopExpenseRow[] = Array.from({ length: 12 }, (_, i) => ({
      id: `id-${i}`,
      key: `k${i}`,
      name: `Cat ${i}`,
      total: 10,
      color: '#000000',
    }));

    render(<TopExpensesRanking items={items} periodExpenses={120} />);

    expect(screen.getByText('Cat 0')).toBeTruthy();
    expect(screen.getByText('Cat 1')).toBeTruthy();
    expect(screen.getByText('Cat 2')).toBeTruthy();
    expect(screen.queryByText('Cat 3')).toBeNull();

    const remaining = screen.getByTestId('reports-remaining-categories');

    expect(remaining.textContent).toContain('9 more categories');
    expect(remaining.textContent).toContain('€-90');
  });

  it('does not throw or show remaining when period expenses are zero', () => {
    render(<TopExpensesRanking items={[food]} periodExpenses={0} />);
    expect(screen.getByText('empty')).toBeTruthy();
    expect(screen.queryByTestId('reports-remaining-categories')).toBeNull();
  });

  it('uses a neutral remaining label when a named Other category is folded', () => {
    const namedOther: TopExpenseRow = {
      id: 'uuid-other',
      key: 'other',
      name: 'Other',
      total: 15,
      color: '#666666',
    };

    render(
      <TopExpensesRanking items={[food, housing, transport, namedOther]} periodExpenses={120} />
    );

    // Only the top three named categories are visible.
    expect(screen.queryByText('Other')).toBeNull();

    const remaining = screen.getByTestId('reports-remaining-categories');

    expect(remaining.textContent).toContain('remainingSpending');
    expect(remaining.textContent).not.toContain('Other');
    expect(remaining.textContent).toContain('€-30');
  });

  it('renders a non-interactive remaining row and links category rows by key', () => {
    render(
      <TopExpensesRanking
        items={[food, housing, transport]}
        periodExpenses={100}
        hrefForCategory={(key) => `/transactions?category=${key}`}
      />
    );

    const foodLink = screen.getByRole('link', { name: /Food/ });
    expect(foodLink.getAttribute('href')).toBe('/transactions?category=food');
    expect(foodLink.getAttribute('href')).not.toContain('uuid-food');

    const remaining = screen.getByTestId('reports-remaining-categories');
    expect(remaining.querySelector('a')).toBeNull();
    expect(remaining.textContent).toContain('remainingSpending');
    expect(remaining.textContent).toContain('€-10');
  });

  it('shows budget credits so category rows sum to net spent', () => {
    const refund: TopExpenseRow = {
      id: 'uuid-refund',
      key: 'refund',
      name: 'Refund',
      total: -41,
      color: '#00aa00',
    };
    render(
      <TopExpensesRanking
        items={[
          { ...food, total: 70, name: 'Gym' },
          { ...housing, total: 58, name: 'Hair' },
          refund,
        ]}
        periodExpenses={87}
      />
    );

    expect(screen.getByText('Gym')).toBeTruthy();
    expect(screen.getByText('Hair')).toBeTruthy();
    expect(screen.getByText('Refund')).toBeTruthy();
    expect(screen.getByText('incomeOffset')).toBeTruthy();
    expect(screen.getByText('+€41')).toHaveClass('text-income');
    expect(screen.getByText('55% of spend')).toBeTruthy();
    expect(screen.getByText('45% of spend')).toBeTruthy();
    expect(screen.queryByText('80% of spend')).toBeNull();
    expect(screen.queryByTestId('reports-remaining-categories')).toBeNull();
  });
});
