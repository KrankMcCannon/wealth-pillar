import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { SetStateAction } from 'react';
import { TransactionsLedger } from './transactions-ledger';
import type { Transaction } from '@/lib/types';
import type { TransactionFiltersState } from '@/server/use-cases/transactions/transaction.logic';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { label?: string; name?: string }) =>
    key === 'clearFilterAria' ? `Remove ${values?.label}` : key,
  useLocale: () => 'it',
}));

vi.mock('@/hooks/use-infinite-scroll-sentinel', () => ({
  useInfiniteScrollSentinel: vi.fn(),
}));

vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('@/features/transactions', () => ({
  TransactionFilters: ({
    filters,
    onFiltersChange,
    onClearBudgetFilter,
  }: {
    filters: TransactionFiltersState;
    onFiltersChange: (filters: TransactionFiltersState) => void;
    onClearBudgetFilter?: () => void;
  }) => (
    <>
      <button
        onClick={() => onFiltersChange({ ...filters, accountId: 'cash', dateRange: 'month' })}
      >
        Draft account
      </button>
      {onClearBudgetFilter ? <button onClick={onClearBudgetFilter}>Exit budget</button> : null}
    </>
  ),
}));

vi.mock('@/components/ui/filters', () => ({
  FilterDrawer: ({
    open,
    children,
    onOpenChange,
  }: {
    open: boolean;
    children: React.ReactNode;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="dialog">
        {children}
        <button onClick={() => onOpenChange(false)}>Cancel draft</button>
      </div>
    ) : null,
  FilterChip: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

vi.mock('./sticky-total', () => ({
  StickyTotal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const mockStoreAccounts = vi.hoisted(() => vi.fn((): import('@/lib/types').Account[] => []));

vi.mock('@/stores/reference-data-store', () => ({
  useAccounts: () => mockStoreAccounts(),
}));

const filters: TransactionFiltersState = {
  searchQuery: '',
  type: 'all',
  dateRange: 'all',
  categoryKey: 'all',
};

function mockSetFilters() {
  return vi.fn<(value: SetStateAction<TransactionFiltersState>) => void>();
}

const tx = (
  overrides: Partial<Transaction> & Pick<Transaction, 'id' | 'amount' | 'description'>
): Transaction => ({
  user_id: 'u1',
  group_id: 'g1',
  category: 'tax',
  date: '2026-09-02',
  type: 'expense',
  account_id: 'a1',
  created_at: '2026-09-02',
  updated_at: '2026-09-02',
  ...overrides,
});

describe('TransactionsLedger day totals', () => {
  it('renders the daily net as a caption, not as a row amount', () => {
    render(
      <TransactionsLedger
        accounts={[]}
        transactions={[
          tx({ id: 'tx-1', amount: 240.91, description: 'Bollo Auto' }),
          tx({ id: 'tx-2', amount: 312.28, description: 'Bolletta Acqua' }),
        ]}
        accountNames={{ a1: 'Revolut' }}
        categories={[]}
        filters={filters}
        setFilters={mockSetFilters()}
        hasMore={false}
        isLoadingMore={false}
        isNavigatingFilters={false}
        onLoadMore={vi.fn()}
        onEditTransaction={vi.fn()}
        onAddTransaction={vi.fn()}
        importHref="/transactions/import"
        emptyTitle="Empty"
        emptyDescription="None"
        selectedUserId={undefined}
      />
    );

    const dayTotal = screen.getByTestId('day-group-total');
    expect(dayTotal).toHaveTextContent('−553,19 €');
    expect(dayTotal).not.toHaveTextContent('Total:');
    expect(dayTotal.querySelector('span:last-child')).toHaveClass('text-base');
    expect(dayTotal.querySelector('span:last-child')).toHaveClass('text-foreground');

    const header = dayTotal.parentElement;
    expect(header).not.toHaveClass('mb-1');
    expect(header).toHaveClass('pb-1');
    expect(header).not.toHaveClass('pb-2');
    expect(header?.parentElement).not.toHaveClass('gap-2');
    expect(header?.parentElement?.parentElement).toHaveClass('mt-3');
    expect(header?.parentElement?.parentElement).toHaveClass('gap-4');

    const row = screen.getByTestId('transaction-row-tx-1');
    expect(row).toHaveTextContent('Bollo Auto');
    expect(row).toHaveTextContent('240,91 €');
    expect(row).not.toHaveTextContent('Total:');
  });
});

function renderLedger(
  filterOverrides: Partial<TransactionFiltersState> = {},
  extras: {
    setFilters?: ReturnType<typeof mockSetFilters>;
    onClearBudgetFilter?: () => void;
    onClearFilters?: () => void;
    onApplyAdvancedFilters?: (filters: TransactionFiltersState) => void;
    hasMore?: boolean;
    accountOrigin?: import('./filters/ledger-origin').LedgerAccountOrigin;
  } = {}
) {
  const setFilters = extras.setFilters ?? mockSetFilters();
  render(
    <TransactionsLedger
      accounts={[]}
      transactions={[tx({ id: 'tx-1', amount: 10, description: 'Caffè' })]}
      accountNames={{ a1: 'Revolut' }}
      categories={[]}
      filters={{ ...filters, ...filterOverrides }}
      setFilters={setFilters}
      hasMore={extras.hasMore ?? false}
      isLoadingMore={false}
      isNavigatingFilters={false}
      onLoadMore={vi.fn()}
      onEditTransaction={vi.fn()}
      onAddTransaction={vi.fn()}
      importHref="/transactions/import"
      emptyTitle="Empty"
      emptyDescription="None"
      selectedUserId={undefined}
      accountOrigin={extras.accountOrigin}
      {...(extras.onApplyAdvancedFilters
        ? { onApplyAdvancedFilters: extras.onApplyAdvancedFilters }
        : {})}
      {...(extras.onClearBudgetFilter ? { onClearBudgetFilter: extras.onClearBudgetFilter } : {})}
      {...(extras.onClearFilters ? { onClearFilters: extras.onClearFilters } : {})}
    />
  );
  return { setFilters };
}

describe('TransactionsLedger filter button', () => {
  it('hides the count when no advanced filters are set', () => {
    renderLedger();
    expect(screen.getByRole('button', { name: 'filters' })).not.toHaveTextContent(/\d/);
    expect(screen.queryByRole('button', { name: 'clearAll' })).toBeNull();
  });

  it('shows how many advanced filters are set', () => {
    renderLedger({ dateRange: 'month', accountId: 'a1' });
    const button = screen.getByRole('button', { name: 'filtersActiveAria' });
    expect(button).toHaveTextContent('filters');
    expect(button).toHaveTextContent('2');
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('clears every filter from the ledger toolbar', () => {
    const setFilters = mockSetFilters();
    const onClearBudgetFilter = vi.fn();
    renderLedger(
      { dateRange: 'month', searchQuery: 'rent', type: 'expense' },
      { setFilters, onClearBudgetFilter }
    );
    screen.getByRole('button', { name: 'clearAll' }).click();
    expect(setFilters).toHaveBeenCalledExactlyOnceWith({
      searchQuery: '',
      type: 'all',
      dateRange: 'all',
      categoryKey: 'all',
      accountId: 'all',
    });
    expect(onClearBudgetFilter).not.toHaveBeenCalled();
  });

  it('offers the global reset when only search and type are active', () => {
    const onClearFilters = vi.fn();
    renderLedger({ searchQuery: 'rent', type: 'expense' }, { onClearFilters });
    fireEvent.click(screen.getByRole('button', { name: 'clearAll' }));
    expect(onClearFilters).toHaveBeenCalledOnce();
  });

  it('separates the origin account from temporary filters and offers two distinct exits', () => {
    const { setFilters } = renderLedger(
      { searchQuery: 'rent', accountId: 'a1' },
      { accountOrigin: { id: 'a1', name: 'Revolut', href: '/accounts/a1' } }
    );
    expect(screen.getByRole('region', { name: 'contextAria' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'backToAccount' })).toHaveAttribute(
      'href',
      '/accounts/a1'
    );
    expect(screen.queryByRole('button', { name: 'Remove Revolut' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'clearWithinAccount' }));
    expect(setFilters).toHaveBeenLastCalledWith({
      ...filters,
      accountId: 'a1',
    });
    fireEvent.click(screen.getByRole('button', { name: 'showAllAccounts' }));
    expect(setFilters).toHaveBeenLastCalledWith({
      ...filters,
      searchQuery: 'rent',
      accountId: 'all',
    });
  });

  it('renders a removable chip for every unresolved reference', () => {
    const { setFilters } = renderLedger({
      accountId: 'missing',
      categoryKey: 'missing',
      budgetId: 'missing',
    });
    expect(screen.getByRole('button', { name: 'filtersActiveAria' })).toHaveTextContent('3');
    expect(screen.getByRole('button', { name: 'Remove unavailable.account' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remove unavailable.category' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Remove unavailable.budget' }));
    expect(setFilters).toHaveBeenCalledExactlyOnceWith({
      ...filters,
      accountId: 'missing',
      categoryKey: 'missing',
    });
  });

  it('removes an account chip while retaining period, type and search', () => {
    const applied = {
      accountId: 'a1',
      dateRange: 'month' as const,
      type: 'expense' as const,
      searchQuery: 'rent',
    };
    const { setFilters } = renderLedger(applied);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Revolut' }));
    expect(screen.getByRole('button', { name: 'filtersActiveAria' })).toHaveFocus();
    expect(setFilters).toHaveBeenCalledExactlyOnceWith({
      ...filters,
      ...applied,
      accountId: 'all',
    });
  });
});

describe('TransactionsLedger spendable', () => {
  it('uses live account balances from the store after mutations', () => {
    mockStoreAccounts.mockReturnValue([
      {
        id: 'cash',
        name: 'Cash',
        type: 'payroll',
        user_ids: ['u1'],
        group_id: 'g1',
        balance: 2293.07,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      },
    ]);
    renderLedger();
    expect(screen.getByText(/2293,07\s€/)).toBeInTheDocument();
    mockStoreAccounts.mockReturnValue([]);
  });

  it('does not track scroll for a filtered ledger that hides the spendable bar', () => {
    const listen = vi.spyOn(window, 'addEventListener');
    try {
      renderLedger({ type: 'expense' });
      expect(listen.mock.calls.some(([event]) => event === 'scroll')).toBe(false);
    } finally {
      listen.mockRestore();
    }
  });

  it('hides the spendable total when a ledger filter is on', () => {
    mockStoreAccounts.mockReturnValue([
      {
        id: 'cash',
        name: 'Cash',
        type: 'payroll',
        user_ids: ['u1'],
        group_id: 'g1',
        balance: 2293.07,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      },
    ]);
    renderLedger({ type: 'expense' });
    expect(screen.queryByText('canSpend')).toBeNull();
    expect(screen.queryByText('2.293,07 €')).toBeNull();
    mockStoreAccounts.mockReturnValue([]);
  });
});

it('marks an unfinished oldest day total as loaded transactions only', () => {
  renderLedger({}, { hasMore: true });
  expect(screen.getByTestId('day-group-total')).toHaveTextContent('partialDayTotal');
});

describe('staged advanced filters', () => {
  it('labels the draft reset explicitly and preserves search and type', () => {
    const onApplyAdvancedFilters = vi.fn();
    renderLedger(
      { accountId: 'a1', type: 'expense', searchQuery: 'rent' },
      { onApplyAdvancedFilters }
    );
    fireEvent.click(screen.getByRole('button', { name: 'filtersActiveAria' }));
    fireEvent.click(screen.getByRole('button', { name: 'clearAdvanced' }));
    fireEvent.click(screen.getByRole('button', { name: 'applyFilters' }));
    expect(onApplyAdvancedFilters).toHaveBeenCalledExactlyOnceWith({
      ...filters,
      accountId: 'all',
      type: 'expense',
      searchQuery: 'rent',
      startDate: null,
      endDate: null,
    });
  });

  it('keeps the source account, search and type when exiting a budget', () => {
    const onApplyAdvancedFilters = vi.fn();
    const applied = {
      accountId: 'a1',
      budgetId: 'b1',
      categoryKeys: ['food', 'fuel'],
      dateRange: 'month' as const,
      searchQuery: 'rent',
      type: 'expense' as const,
    };
    renderLedger(applied, {
      accountOrigin: { id: 'a1', name: 'Revolut', href: '/accounts/a1' },
      onApplyAdvancedFilters,
      onClearBudgetFilter: vi.fn(),
    });
    fireEvent.click(screen.getByRole('button', { name: 'filtersActiveAria' }));
    const drawer = within(screen.getByRole('dialog'));
    fireEvent.click(drawer.getByRole('button', { name: 'Exit budget' }));
    expect(onApplyAdvancedFilters).not.toHaveBeenCalled();
    fireEvent.click(drawer.getByRole('button', { name: 'applyFilters' }));
    expect(onApplyAdvancedFilters).toHaveBeenCalledExactlyOnceWith({
      ...filters,
      accountId: 'a1',
      type: 'expense',
      searchQuery: 'rent',
      startDate: null,
      endDate: null,
    });
  });

  it('applies a draft once and discards a cancelled draft', () => {
    const onApplyAdvancedFilters = vi.fn();
    const setFilters = mockSetFilters();
    renderLedger({}, { onApplyAdvancedFilters, setFilters });
    fireEvent.click(screen.getByRole('button', { name: 'filters' }));
    fireEvent.click(screen.getByRole('button', { name: 'Draft account' }));
    expect(onApplyAdvancedFilters).not.toHaveBeenCalled();
    expect(setFilters).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'filters' }));
    fireEvent.click(screen.getByRole('button', { name: 'applyFilters' }));
    expect(onApplyAdvancedFilters).toHaveBeenCalledWith(
      expect.not.objectContaining({ accountId: 'cash' })
    );
    onApplyAdvancedFilters.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'filters' }));
    fireEvent.click(screen.getByRole('button', { name: 'Draft account' }));
    fireEvent.click(screen.getByRole('button', { name: 'applyFilters' }));
    expect(onApplyAdvancedFilters).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ accountId: 'cash', dateRange: 'month' })
    );
  });
});
