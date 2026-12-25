import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent, within } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ComponentProps } from 'react';
import type { Transaction } from '@/lib/types';
import HomeContent from '../../../../app/[locale]/(dashboard)/home/home-content';

const state = vi.hoisted(() => ({
  selected: undefined as string | undefined,
  openModal: vi.fn(),
  setScope: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: state.refresh }) }));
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
  useUserFilter: () => ({ selectedUserId: state.selected, setSelectedGroupFilter: state.setScope }),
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
      accountOwnerIds: ['u1', 'u2'],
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
  vi.clearAllMocks();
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
  it('shows an unavailable balance instead of zero and keeps entry open', async () => {
    await show({ balances: Promise.resolve(null) });
    const hero = screen.getByRole('region', { name: 'spendableLabel' });
    expect(within(hero).getByRole('status')).toHaveTextContent('sectionUnavailable');
    expect(within(hero).getByRole('link', { name: 'spendableViewAll' })).toBeVisible();
    expect(within(hero).queryByText(/0[.,]00/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'addMovement' }));
    expect(state.openModal).toHaveBeenCalledWith('transaction');
  });

  it('renders a real zero in the visible scope without substituting the group balance', async () => {
    const balances = (await props().balances)!;
    await show({
      balances: Promise.resolve({
        ...balances,
        spendableByUserId: { u1: 0 },
        reserveByUserId: { u1: 0 },
      }),
    });
    const hero = within(screen.getByRole('region', { name: 'spendableLabel' }));
    expect(hero.getByText(/0[.,]00/)).toBeVisible();
    expect(hero.queryByRole('status')).not.toBeInTheDocument();
    expect(hero.queryByText('reserveLabel')).not.toBeInTheDocument();
  });

  it('shows a real zero for a member with no accounts in a complete account read', async () => {
    state.selected = 'u2';
    const balances = (await props().balances)!;
    await show({
      viewer: { id: 'u1', role: 'admin' },
      balances: Promise.resolve({
        ...balances,
        accountOwnerIds: ['u1'],
        spendableByUserId: { u1: 110 },
        reserveByUserId: { u1: 2 },
      }),
    });
    const hero = within(screen.getByRole('region', { name: 'spendableLabel' }));
    expect(hero.getByText(/0[.,]00/)).toBeVisible();
  });

  it('shows an unavailable balance when an authorized scope has incomplete totals', async () => {
    state.selected = 'u2';
    const balances = (await props().balances)!;
    await show({
      viewer: { id: 'u1', role: 'admin' },
      balances: Promise.resolve({
        ...balances,
        spendableByUserId: { u1: 110 },
        reserveByUserId: { u1: 2 },
      }),
    });
    const hero = within(screen.getByRole('region', { name: 'spendableLabel' }));
    expect(hero.getByRole('status')).toHaveTextContent('sectionUnavailable');
    expect(hero.queryByText(/0[.,]00/)).not.toBeInTheDocument();
  });

  it('does not silently substitute group money or allow an entry for a removed member', async () => {
    state.selected = 'removed';
    await show({ viewer: { id: 'u1', role: 'admin' } });
    expect(screen.getByRole('heading', { name: 'scopeNotFound' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'spendableLabel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'addMovement' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'scopeRetry' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'scopeShowGroup' })).toHaveAttribute('href', '/home');
    expect(state.setScope).not.toHaveBeenCalled();
  });

  it('offers retry on directory failure in a member view but keeps the explicit group view usable', async () => {
    state.selected = 'u2';
    const overrides = {
      viewer: { id: 'u1', role: 'admin' as const },
      users: Promise.resolve(null),
    };
    const view = (searchParams = '') => (
      <NuqsTestingAdapter searchParams={searchParams}>
        <HomeContent {...props(overrides)} />
      </NuqsTestingAdapter>
    );
    const result = await act(async () => render(view()));
    expect(screen.queryByText(/550/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'scopeShowGroup' })).toHaveAttribute('href', '/home');
    fireEvent.click(screen.getByRole('button', { name: 'scopeRetry' }));
    expect(state.refresh).toHaveBeenCalledTimes(1);
    expect(state.setScope).not.toHaveBeenCalled();
    state.selected = undefined;
    await act(async () => result.rerender(view()));
    expect(
      within(screen.getByRole('region', { name: 'spendableLabel' })).getByText(/550/)
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'addMovement' })).toBeVisible();
  });

  it('keeps peer transfers read-only while a normal movement opens the existing editor', async () => {
    const expense: Transaction = {
      id: 'expense',
      description: 'Lunch',
      amount: 12.5,
      type: 'expense',
      category: 'food',
      date: '2026-10-12',
      created_at: '2026-10-12',
      updated_at: '2026-10-12',
      user_id: 'u1',
      account_id: 'wallet',
    };
    const sent: Transaction = {
      ...expense,
      id: 'sent',
      description: 'Private peer note',
      type: 'transfer',
      member_transfer_direction: 'sent',
    };
    const received = { ...sent, id: 'received', member_transfer_direction: 'received' as const };
    await show({
      recent: Promise.resolve({ all: [], byUserId: { u1: [sent, received, expense] } }),
    });
    const recent = within(screen.getByRole('region', { name: 'recentActivityTitle' }));
    expect(recent.queryByText('Private peer note')).not.toBeInTheDocument();
    expect(recent.getByText(/memberTransfer.sent/).closest('li')).toHaveTextContent(/-.*12[.,]50/);
    expect(recent.getByText(/memberTransfer.received/).closest('li')).toHaveTextContent(
      /\+.*12[.,]50/
    );
    const open = recent.getByRole('button', { name: /Lunch/ });
    expect(recent.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(open);
    expect(open).toHaveFocus();
    expect(state.openModal).toHaveBeenCalledWith('transaction', 'expense');
  });
});
