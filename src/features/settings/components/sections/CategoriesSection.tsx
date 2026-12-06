'use client';

import { Tag } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { stitchHome, stitchSettings as s } from '@/styles/home-design-foundation';
import { SettingsRow } from './settings-row';
export function CategoriesSection() {
  const t = useTranslations('SettingsSections.Categories');

  return (
    <section className={stitchHome.scanSection}>
      <h3 className={s.sectionEyebrow}>{t('title')}</h3>
      <div className={s.sectionCard}>
        <SettingsRow
          icon={<Tag className={s.rowIcon} aria-hidden />}
          label={t('manageTitle')}
          internalHref="/settings/categories"
          divider={false}
        />
      </div>
    </section>
  );
}
