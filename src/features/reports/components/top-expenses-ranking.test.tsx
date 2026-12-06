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
  contributionCount: 1,
  color: '#00aa00',
};
const housing: TopExpenseRow = {
  id: 'uuid-housing',
  key: 'housing',
  name: 'Housing',
  total: 30,
  contributionCount: 1,
  color: '#0000aa',
};
const transport: TopExpenseRow = {
  id: 'uuid-transport',
  key: 'transport',
  name: 'Transport',
  total: 20,
  contributionCount: 1,
  color: '#aa0000',
};

describe('TopExpensesRanking', () => {
  it('keeps the expansion preference through period/member data changes and an empty context', () => {
    const extra = { ...food, id: 'extra', key: 'health', name: 'Health', total: 10 };
    const view = render(<TopExpensesRanking items={[food, housing, transport, extra]} />);
    fireEvent.click(screen.getByRole('button', { name: 'showAll' }));
    view.rerender(<TopExpensesRanking items={[]} />);
    expect(screen.getByText('empty')).toBeInTheDocument();
    view.rerender(
      <TopExpensesRanking items={[food, housing, transport, { ...extra, total: 20 }]} />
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
    render(<TopExpensesRanking items={[]} />);
    expect(screen.getByText('empty')).toBeTruthy();
  });

  it('shows static spending shares, not task progress or percentages of the max row', () => {
    render(<TopExpensesRanking items={[food, housing, transport]} />);

    expect(screen.getByText('44% of spend')).toBeTruthy();
    expect(screen.getByText('33% of spend')).toBeTruthy();
    expect(screen.getByText('22% of spend')).toBeTruthy();
    expect(screen.queryByText('100% of spend')).toBeNull();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    const foodRow = screen.getByText('Food').closest('div')?.parentElement;
    const bar = foodRow?.querySelector('[aria-hidden="true"] > div[style*="width"]');
    expect(bar).toHaveStyle({ width: '44%' });
  });

  it('folds named rows after three into remaining categories', () => {
    const items: TopExpenseRow[] = Array.from({ length: 12 }, (_, i) => ({
      id: `id-${i}`,
      key: `k${i}`,
      name: `Cat ${i}`,
      total: 10,
      contributionCount: 1,
      color: '#000000',
    }));

    render(<TopExpensesRanking items={items} />);

    expect(screen.getByText('Cat 0')).toBeTruthy();
    expect(screen.getByText('Cat 1')).toBeTruthy();
    expect(screen.getByText('Cat 2')).toBeTruthy();
    expect(screen.queryByText('Cat 3')).toBeNull();

    const remaining = screen.getByTestId('reports-remaining-categories');

    expect(remaining.textContent).toContain('9 more categories');
    expect(remaining.textContent).toContain('€-90');
  });

  it('shows compensated and credit-only categories, with links and no artificial expense share', () => {
    const cancelled = { ...housing, total: 0, contributionCount: 2 };
    const credit = { ...food, total: -40 };
    render(<TopExpensesRanking items={[cancelled, credit]} hrefForCategory={(key) => '/' + key} />);
    expect(screen.queryByText('empty')).not.toBeInTheDocument();
    expect(screen.getByText('€0')).toHaveClass('text-foreground');
    expect(screen.getByText('offset')).toBeInTheDocument();
    expect(screen.getByText('+€40')).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.queryByText(/% of spend/)).not.toBeInTheDocument();
  });

  it('keeps all categories visible when a period balance is zero', () => {
    render(<TopExpensesRanking items={[food, { ...housing, total: -40 }]} />);
    expect(screen.getByText('€-40')).toBeInTheDocument();
    expect(screen.getByText('+€40')).toBeInTheDocument();
  });

  it('shows budget credits so category rows sum to net spent', () => {
    const refund: TopExpenseRow = {
      id: 'uuid-refund',
      key: 'refund',
      name: 'Refund',
      total: -41,
      contributionCount: 1,
      color: '#00aa00',
    };
    render(
      <TopExpensesRanking
        items={[
          { ...food, total: 70, name: 'Gym' },
          { ...housing, total: 58, name: 'Hair' },
          refund,
        ]}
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
