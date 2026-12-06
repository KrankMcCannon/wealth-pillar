import { Suspense } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/lib/types';
import type { ReportsPageData, ReportsView } from '@/server/use-cases/pages/reports-page.use-case';
import ReportsContent from './reports-content';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push }),
  usePathname: () => window.location.pathname.replace(/^\/it/, ''),
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({ dateTimeRange: () => 'range' }),
}));
vi.mock('@/hooks/use-page-header', () => ({ usePageHeader: () => undefined }));
vi.mock('@/components/layout', () => ({
  HomeDashboardMain: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock('@/components/shared/user-selector', () => ({
  default: ({ onChange, value }: { onChange: (value: string) => void; value: string }) => (
    <>
      <output aria-label="Selected member">{value}</output>
      <button onClick={() => onChange('member-9')}>Select member</button>
    </>
  ),
}));
vi.mock('@/features/reports/components/reports-time-filter', () => ({
  ReportsTimeFilter: ({
    onChange,
    children,
  }: {
    onChange: (value: string) => void;
    children: React.ReactNode;
  }) => (
    <div>
      <button onClick={() => onChange('weekly')}>Weekly</button>
      {children}
    </div>
  ),
}));
vi.mock('@/features/reports/components/reports-hero', () => ({ ReportsHero: () => null }));
vi.mock('@/features/reports/components/reserve-section', () => ({ ReserveSection: () => null }));
vi.mock('@/features/reports/components/top-expenses-ranking', () => ({
  TopExpensesRanking: () => null,
}));
vi.mock('@/features/reports/components/account-breakdown-section', () => ({
  AccountBreakdownSection: () => null,
}));
vi.mock('@/features/reports/components/report-periods-details', () => ({
  ReportPeriodsDetails: ({
    hrefForPeriod,
  }: {
    hrefForPeriod: (period: { id: string }) => string;
  }) => <a href={hrefForPeriod({ id: 'closed-1' })}>Period</a>,
}));

const data = {
  section: { topExpenses: [] },
  scope: 'all',
  currentWindow: { start: '2026-10-01', end: '2026-10-31' },
  comparisonWindow: null,
  comparison: null,
} as unknown as ReportsPageData;

async function mountReports(role: User['role'] = 'admin', viewMode?: ReportsView) {
  function ui(scope = role === 'member' ? 'viewer' : 'all') {
    return (
      <Suspense fallback="loading">
        <ReportsContent
          currentUser={{ id: 'viewer', role } as User}
          groupUsers={[{ id: 'member-9' } as User, { id: 'viewer' } as User]}
          reportsBundlePromise={Promise.resolve({ ...data, scope })}
          initialPreset="monthly"
          {...(viewMode ? { view: viewMode } : {})}
        />
      </Suspense>
    );
  }
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(ui());
  });
  return {
    ...view,
    async applyScope(scope: string) {
      await act(async () => {
        view.rerender(ui(scope));
      });
    },
  };
}

describe('Reports insights navigation', () => {
  beforeEach(() => {
    push.mockClear();
    window.history.replaceState(null, '', '/it/reports?preset=monthly');
  });
  afterEach(() => vi.restoreAllMocks());

  it('links to separate comparison and cycle routes without rendering their detail', async () => {
    await mountReports();
    expect(screen.getByRole('link', { name: 'dateComparisonEntry' })).toHaveAttribute(
      'href',
      '/reports/comparison?preset=monthly'
    );
    expect(screen.getByRole('link', { name: 'budgetCyclesEntry' })).toHaveAttribute(
      'href',
      '/reports/cycles?preset=monthly'
    );
    expect(screen.getByText('accountDetailsTitle')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Period' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select member' }));
    expect(push).toHaveBeenCalledWith('/reports?preset=monthly&member=member-9', { scroll: false });
    expect(screen.getByLabelText('Selected member')).toHaveTextContent('all');
  });

  it('returns from cycle detail to the filter context and applies new filters on the cycles route', async () => {
    window.history.replaceState(null, '', '/it/reports/cycles?preset=monthly');
    await mountReports('admin', 'cycles');
    const href = screen.getByRole('link', { name: 'Period' }).getAttribute('href')!;
    const detail = new URL(href, 'https://internal.test');
    expect(detail.pathname).toBe('/reports/periods/closed-1');
    expect(detail.searchParams.get('from')).toBe('/reports/cycles?preset=monthly');
    fireEvent.click(screen.getByRole('button', { name: 'Weekly' }));
    expect(push).toHaveBeenCalledWith('/reports/cycles?preset=weekly', { scroll: false });
  });

  it('uses the comparison route while changing filters and shows a missing comparison without exposing overview panels', async () => {
    window.history.replaceState(null, '', '/it/reports/comparison?preset=monthly');
    await mountReports('admin', 'comparison');
    expect(screen.getByText('dateComparisonUnavailable')).toBeVisible();
    expect(screen.queryByText('accountDetailsTitle')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Weekly' }));
    expect(push).toHaveBeenCalledWith('/reports/comparison?preset=weekly', { scroll: false });
  });

  it('pairs the selector with the returned server data, not an unapplied URL filter', async () => {
    const view = await mountReports();
    expect(screen.getByLabelText('Selected member')).toHaveTextContent('all');
    fireEvent.click(screen.getByRole('button', { name: 'Select member' }));
    expect(screen.getByLabelText('Selected member')).toHaveTextContent('all');
    await view.applyScope('member-9');
    expect(screen.getByLabelText('Selected member')).toHaveTextContent('member-9');
    await view.applyScope('all');
    expect(screen.getByLabelText('Selected member')).toHaveTextContent('all');
  });

  it('ignores unknown people in shared URLs and keeps members scoped to themselves', async () => {
    window.history.replaceState(null, '', '/it/reports?preset=monthly&member=foreign-user');
    const view = await mountReports();
    expect(screen.getByLabelText('Selected member')).toHaveTextContent('all');
    view.unmount();
    await mountReports('member');
    expect(screen.getByLabelText('Selected member')).toHaveTextContent('viewer');
    fireEvent.click(screen.getByRole('button', { name: 'Select member' }));
    expect(screen.getByLabelText('Selected member')).toHaveTextContent('viewer');
  });
});
