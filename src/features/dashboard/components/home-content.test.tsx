import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent, within } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ComponentProps } from 'react';
import HomeContent from '../../../../app/[locale]/(dashboard)/home/home-content';

const state = vi.hoisted(() => ({ selected: undefined as string | undefined, openModal: vi.fn() }));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/hooks', () => ({
  useUserFilter: () => ({
    selectedGroupFilter: state.selected ?? 'all',
    setSelectedGroupFilter: vi.fn(),
  }),
}));
vi.mock('@/hooks/state/use-user-filter', () => ({
  useUserFilter: () => ({ selectedUserId: state.selected, setSelectedGroupFilter: vi.fn() }),
}));
vi.mock('@/lib/navigation/url-state', () => ({
  useModalState: () => ({ openModal: state.openModal }),
}));
vi.mock('@/hooks/use-page-header', () => ({ usePageHeader: vi.fn() }));

type Props = ComponentProps<typeof HomeContent>;
function props(overrides: Partial<Props> = {}): Props {
  return {
    viewer: { id: 'u1', role: 'member' },
    users: Promise.resolve([
      { id: 'u1', name: 'Alex' },
      { id: 'u2', name: 'Sam' },
    ]),
    balances: Promise.resolve({
      totalBalanceAll: 555,
      spendableBalanceAll: 550,
      reserveBalanceAll: 5,
      totalBalanceByUserId: { u1: 112, u2: 234 },
      spendableByUserId: { u1: 110, u2: 231 },
      reserveByUserId: { u1: 2, u2: 3 },
    }),
    budgets: Promise.resolve({ all: [], byUserId: { u1: [], u2: [] } }),
    upcoming: Promise.resolve({ all: [], byUserId: { u1: [], u2: [] } }),
    recent: Promise.resolve({ all: [], byUserId: { u1: [], u2: [] } }),
    ...overrides,
  };
}

async function show(overrides?: Partial<Props>, searchParams = '') {
  await act(async () => {
    render(
      <NuqsTestingAdapter searchParams={searchParams}>
        <HomeContent {...props(overrides)} />
      </NuqsTestingAdapter>
    );
  });
}

beforeEach(() => {
  state.selected = undefined;
  state.openModal.mockClear();
});

describe('HomeContent', () => {
  it('lets the welcome URL show the first movement prompt and dismiss it without losing Home actions', async () => {
    await show(undefined, '?welcome=1');
    const welcome = screen.getByRole('region', { name: 'title' });
    fireEvent.click(within(welcome).getByRole('button', { name: 'record' }));
    expect(state.openModal).toHaveBeenCalledWith('transaction');

    fireEvent.click(within(welcome).getByRole('button', { name: 'dismiss' }));
    const add = await screen.findByRole('button', { name: 'addMovement' });
    expect(screen.queryByRole('region', { name: 'title' })).not.toBeInTheDocument();
    expect(add).toHaveFocus();
  });

  it('renders the balance and add action while the budget is still loading', async () => {
    const budget = Promise.withResolvers<Awaited<Props['budgets']>>();
    await show({ budgets: budget.promise });
    const hero = await screen.findByRole('region', { name: 'spendableLabel', busy: false });
    expect(within(hero).getByText(/110/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'budgetTitle', busy: true })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'addMovement' }));
    expect(state.openModal).toHaveBeenCalledWith('transaction');
    await act(async () => budget.resolve(null));
    expect(
      within(screen.getByRole('region', { name: 'budgetTitle' })).getByText('sectionUnavailable')
    ).toBeVisible();
    expect(within(hero).getByText(/110/)).toBeInTheDocument();
    expect(screen.queryByText('budgetEmpty')).not.toBeInTheDocument();
  });

  it('keeps the admin perspective across accounts, budgets and movements', async () => {
    state.selected = 'u2';
    await show({ viewer: { id: 'u1', role: 'admin' } });
    const hero = await screen.findByRole('region', { name: 'spendableLabel', busy: false });
    expect(within(hero).getByText(/231/)).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    const url = new URL(
      screen.getByRole('link', { name: 'spendableViewAll' }).getAttribute('href')!,
      'https://test.local'
    );
    expect(url.searchParams.get('user')).toBe('u2');
    expect(url.searchParams.get('from')).toBe('/home?user=u2');
    const upcoming = new URL(
      (await screen.findByRole('link', { name: 'upcomingViewAll' })).getAttribute('href')!,
      'https://test.local'
    );
    expect(upcoming.searchParams.get('tab')).toBe('Recurrent');
    expect(upcoming.searchParams.get('user')).toBe('u2');
  });

  it('ignores a member-supplied peer filter and never links to it', async () => {
    state.selected = 'u2';
    await show();
    const hero = await screen.findByRole('region', { name: 'spendableLabel', busy: false });
    expect(within(hero).getByText(/110/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'spendableViewAll' })).toHaveAttribute(
      'href',
      '/accounts?from=%2Fhome'
    );
  });
});
