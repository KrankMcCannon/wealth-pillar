'use client';

import { useTranslations } from 'next-intl';
import { HomeDashboardMain } from '@/components/layout/home-dashboard-layout';
import { usePageHeader } from '@/hooks/use-page-header';
import { CategoryDirectory } from './category-directory';

export function CategoriesDirectoryPage() {
  const t = useTranslations('SettingsSections.Categories');
  usePageHeader({ title: t('modalTitle'), backHref: '/settings' });

  return (
    <HomeDashboardMain id="main-settings-categories">
      <CategoryDirectory />
    </HomeDashboardMain>
  );
}
