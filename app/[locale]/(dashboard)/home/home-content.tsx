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
import { HomeScopeRecovery } from '@/features/dashboard/components/home-scope-recovery';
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
import { stitchHome, stitchSurface } from '@/styles/home-design-foundation';
import { cn } from '@/lib/utils';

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
      <Suspense fallback={<HomePlaceholder title={t('spendableLabel')} hero />}>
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
  const requested = admin ? selectedUserId : undefined;
  const options = requested !== undefined ? use(users) : null;
  if (requested !== undefined && !options?.some(({ id }) => id === requested)) {
    return <HomeScopeRecovery unavailable={options === null} />;
  }
  const selected = requested;
  const scope = admin ? selected : viewer.id;
  const selectedMemberName = options?.find(({ id }) => id === selected)?.name?.trim();
  const withUser = (path: string) => {
    if (!selected) return path;
    return `${path}${path.includes('?') ? '&' : '?'}user=${encodeURIComponent(selected)}`;
  };
  const homeLink = (path: string) => withReturnTo(withUser(path), withUser('/home'));

  return (
    <div className="flex min-w-0 flex-col gap-5">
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
      <Suspense fallback={<HomePlaceholder title={t('spendableLabel')} hero />}>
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
              className={cn(
                stitchSurface.primaryCta,
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-fit'
              )}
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
      <div className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2">
        <HomeSlice
          title={t('budgetTitle')}
          linkLabel={t('budgetViewAll')}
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
          linkLabel={t('upcomingViewAll')}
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
        linkLabel={t('recentActivityViewAll')}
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
  const spendable = userId ? data?.spendableByUserId[userId] : data?.spendableBalanceAll;
  const reserve = userId ? data?.reserveByUserId[userId] : data?.reserveBalanceAll;
  // An authoritative account list can establish a genuine zero for a member
  // without accounts. Missing totals for an owner remain unavailable.
  const noAccounts = Boolean(
    userId &&
    data?.accountOwnerIds &&
    !data.accountOwnerIds.includes(userId) &&
    spendable === undefined &&
    reserve === undefined
  );
  if (!data || (!noAccounts && (spendable === undefined || reserve === undefined))) {
    return (
      <HomeUnavailable
        title={t('spendableLabel')}
        href={href}
        linkLabel={t('spendableViewAll')}
        hero
      />
    );
  }
  return <HomeBalance href={href} spendable={spendable ?? 0} reserve={reserve ?? 0} />;
}

function HomeSlice<T>({
  result,
  scope,
  title,
  href,
  linkLabel,
  children,
}: {
  result: Promise<HomeByScope<T[]> | null>;
  scope: string | undefined;
  title: string;
  href: string;
  linkLabel: string;
  children: (rows: T[]) => ReactNode;
}) {
  return (
    <Suspense fallback={<HomePlaceholder title={title} />}>
      <ResolvedSlice result={result} scope={scope} title={title} href={href} linkLabel={linkLabel}>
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
  linkLabel,
  children,
}: {
  result: Promise<HomeByScope<T[]> | null>;
  scope: string | undefined;
  title: string;
  href: string;
  linkLabel: string;
  children: (rows: T[]) => ReactNode;
}) {
  const data = use(result);
  return data ? (
    children(scope ? (data.byUserId[scope] ?? []) : data.all)
  ) : (
    <HomeUnavailable title={title} href={href} linkLabel={linkLabel} />
  );
}

function HomePlaceholder({ title, hero = false }: { title: string; hero?: boolean }) {
  return (
    <section
      aria-busy="true"
      aria-label={title}
      className={hero ? stitchHome.briefingPanel : stitchHome.overviewSection}
    >
      <div className={stitchHome.scanSectionTitle}>{title}</div>
      <Skeleton className={hero ? 'h-10 w-2/3' : 'h-5 w-2/3'} />
    </section>
  );
}

function HomeUnavailable({
  title,
  href,
  linkLabel,
  hero = false,
}: {
  title: string;
  href: string;
  linkLabel: string;
  hero?: boolean;
}) {
  const t = useTranslations('HomeContent');
  return (
    <section
      className={hero ? stitchHome.briefingPanel : stitchHome.overviewSection}
      aria-label={title}
    >
      <div className={stitchHome.overviewHeader}>
        <h2 className={stitchHome.scanSectionTitle}>{title}</h2>
        <Link href={href} prefetch={false} className={stitchHome.overviewLink}>
          {linkLabel}
        </Link>
      </div>
      <p className="text-sm text-muted-foreground" role="status">
        {t('sectionUnavailable')}
      </p>
    </section>
  );
}
