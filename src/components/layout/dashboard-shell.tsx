'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { SkipLink } from './skip-link';
import { BottomNavigation } from './bottom-navigation';
import { Header } from './header';
import { PageContainer } from './page-container';
import { useDashboardHeaderStore } from './dashboard-header-store';

interface DashboardShellProps {
  children: ReactNode;
}

export function DashboardShell({ children }: Readonly<DashboardShellProps>) {
  const headerConfig = useDashboardHeaderStore((state) => state.config);
  const t = useTranslations('BottomNav');

  return (
    <PageContainer>
      <SkipLink label={t('skipToContent')} />

      <Header
        ready={headerConfig.ready === true}
        {...(headerConfig.title !== undefined ? { title: headerConfig.title } : {})}
        showBack={headerConfig.showBack ?? false}
        {...(headerConfig.routePath !== undefined ? { routePath: headerConfig.routePath } : {})}
        {...(headerConfig.backHref !== undefined ? { backHref: headerConfig.backHref } : {})}
      />

      <div id="content-start" tabIndex={-1} className="min-w-0">
        {children}
      </div>

      <BottomNavigation />
    </PageContainer>
  );
}
