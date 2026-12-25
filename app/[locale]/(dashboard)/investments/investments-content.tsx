'use client';

import dynamic from 'next/dynamic';
import { Suspense, use, useCallback, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/routing';
import { HomeDashboardMain, PageFab } from '@/components/layout';
import { SimulatorLoading } from '@/features/investments/components/simulator-loading';
import { isAdmin } from '@/lib/utils/permissions';
import { investmentViewHref } from '@/features/investments/utils/investment-view-href';
import { parseAccountsReturnTo } from '@/features/accounts/utils/accounts-return';
import { usePageHeader } from '@/hooks/use-page-header';
import UserSelector from '@/components/shared/user-selector';
import { PageTabsSticky, PageTabPanel } from '@/components/shared/page-tabs';
import { User } from '@/lib';
import { PersonalInvestmentTab } from '@/features/investments/components/personal-investment-tab';
import { stitchInvestments } from '@/styles/home-design-foundation';
import { useModalState, useTabState } from '@/lib/navigation/url-state';
import type {
  InvestmentPageView,
  InvestmentsPageData,
} from '@/server/use-cases/pages/investments-page.use-case';

const SandboxForecastTab = dynamic(
  () =>
    import('@/features/investments/components/sandbox-forecast-tab').then(
      (m) => m.SandboxForecastTab
    ),
  { ssr: false, loading: SimulatorLoading }
);

const InvestmentAnalysisView = dynamic(
  () =>
    import('@/features/investments/components/investment-analysis-view').then(
      (m) => m.InvestmentAnalysisView
    ),
  { loading: () => <div aria-busy="true" className={stitchInvestments.chartCard} /> }
);

interface InvestmentsContentProps {
  view: InvestmentPageView;
  currentUser: User;
  groupUsers: User[];
  pageDataPromise: Promise<InvestmentsPageData>;
}

export default function InvestmentsContent({
  view,
  currentUser,
  groupUsers,
  pageDataPromise,
}: InvestmentsContentProps) {
  const pageData = use(pageDataPromise);
  const {
    summary,
    investedAllocation,
    marketValueAllocation,
    portfolioHistory,
    marketDataUpdatedAt,
    indexData,
    currentIndex,
    holdings,
  } = pageData;

  const t = useTranslations('InvestmentsContent');
  const tActionMenu = useTranslations('Header.ActionMenu');
  const { openModal, modal } = useModalState();
  const { activeTab, setActiveTab } = useTabState('personal');
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startNavigation] = useTransition();

  const admin = isAdmin(currentUser);
  const analysis = view === 'analysis';
  const overviewHref = investmentViewHref('overview', searchParams, pageData.userScope, admin);
  const analysisHref = investmentViewHref('analysis', searchParams, pageData.userScope, admin);

  const handleUserChange = useCallback(
    (userId: string) => {
      startNavigation(() => router.push(investmentViewHref(view, searchParams, userId, admin)));
    },
    [view, admin, router, searchParams]
  );
  const people = (
    <UserSelector
      hideTitle
      currentUser={currentUser}
      users={groupUsers}
      value={pageData.userScope}
      onChange={handleUserChange}
    />
  );

  usePageHeader({
    title: t(analysis ? 'analysisTitle' : 'headerTitle'),
    backHref: analysis ? overviewHref : (parseAccountsReturnTo(searchParams) ?? '/accounts'),
  });

  if (analysis) {
    return (
      <HomeDashboardMain id="main-investments-analysis">
        {people}
        <InvestmentAnalysisView
          investedAllocation={investedAllocation}
          marketValueAllocation={marketValueAllocation}
          portfolioHistory={portfolioHistory}
          indexData={indexData}
          currentIndex={currentIndex}
        />
      </HomeDashboardMain>
    );
  }

  return (
    <>
      <PageTabsSticky
        value={activeTab}
        onValueChange={setActiveTab}
        ariaLabel={t('mainLandmark')}
        items={[
          { value: 'personal', label: t('tabs.personal') },
          { value: 'sandbox', label: t('tabs.sandbox') },
        ]}
        leading={people}
      />

      <HomeDashboardMain id="main-investments">
        <PageTabPanel
          value="sandbox"
          active={activeTab === 'sandbox'}
          className={stitchInvestments.mainStack}
        >
          <Suspense fallback={<SimulatorLoading />}>
            <SandboxForecastTab />
          </Suspense>
        </PageTabPanel>
        <PageTabPanel
          value="personal"
          active={activeTab === 'personal'}
          className={stitchInvestments.mainStack}
        >
          <PersonalInvestmentTab
            summary={summary}
            marketDataUpdatedAt={marketDataUpdatedAt}
            holdings={holdings}
            analysisHref={analysisHref}
          />
        </PageTabPanel>
      </HomeDashboardMain>
      <PageFab
        onClick={() => openModal('investment')}
        ariaLabel={tActionMenu('newInvestment')}
        testId="investments-fab-add"
        hidden={activeTab === 'sandbox' || modal !== null || holdings.length === 0}
      />
    </>
  );
}
