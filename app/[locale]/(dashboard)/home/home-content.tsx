'use client';

import { focusModalOpener } from '@/lib/navigation/focus-modal-opener';
import { Suspense, use } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { HomeDashboardMain } from '@/components/layout/home-dashboard-layout';
import UserSelector from '@/components/shared/user-selector';
import { Skeleton } from '@/components/ui/skeleton';
import { usePageHeader } from '@/hooks/use-page-header';
import { useUserFilter } from '@/hooks/state/use-user-filter';
import { useModalState } from '@/lib/navigation/url-state';
import { withReturnTo } from '@/lib/navigation/return-to';
import { isAdmin } from '@/lib/utils/permissions';
import { Link } from '@/i18n/routing';
import { OnboardingWelcome } from '@/features/onboarding/components/onboarding-welcome';
import { HomeBalance } from '@/features/dashboard/components/home-balance';
import { BudgetSection } from '@/features/budgets/components/budget-section';
import { HomeUpcomingSection } from '@/features/recurring/components/home-upcoming-section';
import { RecentActivitySection } from '@/features/transactions/components/recent-activity-section';
import { useRecurringEditStore } from '@/features/recurring/stores/recurring-edit-store';
import { useTransactionEditStore } from '@/features/transactions/stores/transaction-edit-store';
import type { User, Transaction } from '@/lib/types';
import type { DecoratedRecurringSeries } from '@/lib/recurring/recurring-view';
import type { DashboardBalanceViewModel } from '@/server/use-cases/accounts/account.logic';
import type { HomeByScope } from '@/server/use-cases/pages/dashboard.use-case';
import type { HomeBudgetRow } from '@/server/use-cases/pages/home-budget-briefing';
import type { ReactNode } from 'react';
import { stitchHome } from '@/styles/home-design-foundation';

interface Props {
  viewer: Pick<User, 'id' | 'role'>;
  users: Promise<Array<Pick<User, 'id' | 'name'>> | null>;
  balances: Promise<DashboardBalanceViewModel | null>;
  budgets: Promise<HomeByScope<HomeBudgetRow[]> | null>;
  upcoming: Promise<HomeByScope<DecoratedRecurringSeries[]> | null>;
  recent: Promise<HomeByScope<Transaction[]> | null>;
}

export default function HomeContent(props: Props) {
  const t = useTranslations('HomeContent');
  usePageHeader();

  return (
    <HomeDashboardMain className="gap-4 pt-2">
      <Suspense fallback={<HomePlaceholder title={t('spendableLabel')} />}>
        <HomeSections {...props} />
      </Suspense>
    </HomeDashboardMain>
  );
}

function HomeSections({ viewer, users, balances, budgets, upcoming, recent }: Props) {
  const t = useTranslations('HomeContent');
  const { selectedUserId, setSelectedGroupFilter } = useUserFilter();
  const { openModal } = useModalState();
  const seedRecurring = useRecurringEditStore((state) => state.setSeed);
  const seedTransaction = useTransactionEditStore((state) => state.setSeed);
  const admin = isAdmin(viewer);
  const options = admin && selectedUserId ? use(users) : null;
  const selected =
    admin && options?.some(({ id }) => id === selectedUserId) ? selectedUserId : undefined;
  const scope = admin ? selected : viewer.id;
  const selectedMemberName = options?.find(({ id }) => id === selected)?.name?.trim();
  const withUser = (path: string) => {
    if (!selected) return path;
    return `${path}${path.includes('?') ? '&' : '?'}user=${encodeURIComponent(selected)}`;
  };
  const homeLink = (path: string) => withReturnTo(withUser(path), withUser('/home'));

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {admin ? (
        <Suspense fallback={null}>
          <HomeSelector
            viewer={viewer}
            result={users}
            selected={selected}
            onChange={setSelectedGroupFilter}
          />
        </Suspense>
      ) : null}
      <Suspense fallback={<HomePlaceholder title={t('spendableLabel')} />}>
        <Balance result={balances} userId={scope} href={homeLink('/accounts')} />
      </Suspense>
      <OnboardingWelcome
        fallback={
          <div className="flex min-w-0 flex-col items-start gap-1">
            <button
              type="button"
              onClick={(event) => {
                focusModalOpener(event.currentTarget);
                openModal('transaction');
              }}
              aria-describedby={selectedMemberName ? 'home-add-movement-context' : undefined}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-fit"
            >
              <Plus size={18} aria-hidden /> {t('addMovement')}
            </button>
            {selectedMemberName ? (
              <p id="home-add-movement-context" className="text-sm text-muted-foreground">
                {t('addMovementContext', { name: selectedMemberName })}
              </p>
            ) : null}
          </div>
        }
      />
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <HomeSlice
          title={t('budgetTitle')}
          result={budgets}
          scope={scope}
          href={homeLink('/budgets')}
        >
          {(rows) => (
            <BudgetSection
              rows={rows}
              allHref={homeLink('/budgets')}
              showOwners={!scope}
              detailHref={(id) => homeLink(`/budgets/${encodeURIComponent(id)}`)}
            />
          )}
        </HomeSlice>
        <HomeSlice
          title={t('upcomingTitle')}
          result={upcoming}
          scope={scope}
          href={homeLink('/transactions?tab=Recurrent')}
        >
          {(rows) => (
            <HomeUpcomingSection
              upcoming={rows}
              href={homeLink('/transactions?tab=Recurrent')}
              onEditRecurringSeries={(item) => {
                seedRecurring(item);
                openModal('recurring', item.id);
              }}
            />
          )}
        </HomeSlice>
      </div>
      <HomeSlice
        title={t('recentActivityTitle')}
        result={recent}
        scope={scope}
        href={homeLink('/transactions')}
      >
        {(rows) => (
          <RecentActivitySection
            transactions={rows}
            href={homeLink('/transactions')}
            onEditTransaction={(item) => {
              seedTransaction(item);
              openModal('transaction', item.id);
            }}
          />
        )}
      </HomeSlice>
    </div>
  );
}

function HomeSelector({
  viewer,
  result,
  selected,
  onChange,
}: {
  viewer: Props['viewer'];
  result: Props['users'];
  selected: string | undefined;
  onChange: (id: string) => void;
}) {
  const options = use(result);
  const t = useTranslations('HomeContent');
  return options ? (
    <UserSelector
      currentUser={viewer}
      users={options}
      value={selected ?? 'all'}
      onChange={onChange}
      hideTitle
    />
  ) : (
    <p className="text-sm text-muted-foreground" role="status">
      {t('scopeUnavailable')}
    </p>
  );
}

function Balance({
  result,
  userId,
  href,
}: {
  result: Props['balances'];
  userId: string | undefined;
  href: string;
}) {
  const data = use(result);
  const t = useTranslations('HomeContent');
  if (!data) return <HomeUnavailable title={t('spendableLabel')} href={href} />;
  return (
    <HomeBalance
      href={href}
      spendable={userId ? (data.spendableByUserId[userId] ?? 0) : data.spendableBalanceAll}
      reserve={userId ? (data.reserveByUserId[userId] ?? 0) : data.reserveBalanceAll}
    />
  );
}

function HomeSlice<T>({
  result,
  scope,
  title,
  href,
  children,
}: {
  result: Promise<HomeByScope<T[]> | null>;
  scope: string | undefined;
  title: string;
  href: string;
  children: (rows: T[]) => ReactNode;
}) {
  return (
    <Suspense fallback={<HomePlaceholder title={title} />}>
      <ResolvedSlice result={result} scope={scope} title={title} href={href}>
        {children}
      </ResolvedSlice>
    </Suspense>
  );
}

function ResolvedSlice<T>({
  result,
  scope,
  title,
  href,
  children,
}: {
  result: Promise<HomeByScope<T[]> | null>;
  scope: string | undefined;
  title: string;
  href: string;
  children: (rows: T[]) => ReactNode;
}) {
  const data = use(result);
  return data ? (
    children(scope ? (data.byUserId[scope] ?? []) : data.all)
  ) : (
    <HomeUnavailable title={title} href={href} />
  );
}

function HomePlaceholder({ title }: { title: string }) {
  return (
    <section aria-busy="true" aria-label={title} className={stitchHome.briefingPanel}>
      <div className={stitchHome.scanSectionTitle}>{title}</div>
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
    </section>
  );
}

function HomeUnavailable({ title, href }: { title: string; href: string }) {
  const t = useTranslations('HomeContent');
  return (
    <section className={stitchHome.briefingPanel} aria-label={title}>
      <h2 className={stitchHome.scanSectionTitle}>{title}</h2>
      <p className="text-sm text-muted-foreground" role="status">
        {t('sectionUnavailable')}
      </p>
      <Link href={href} prefetch={false} className={stitchHome.viewAllLink}>
        {t('openSection')}
      </Link>
    </section>
  );
}
