'use client';

import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { stitchHome, stitchSettings as s } from '@/styles/home-design-foundation';

interface SupportSectionProps {
  isSigningOut: boolean;
  onSignOut: () => void;
}

export function SupportSection({ isSigningOut, onSignOut }: Readonly<SupportSectionProps>) {
  const t = useTranslations('SettingsSections.Support');

  return (
    <section className={stitchHome.scanSection}>
      <h3 className={s.sectionEyebrow}>{t('title')}</h3>
      <button type="button" className={s.logoutButton} onClick={onSignOut} disabled={isSigningOut}>
        <LogOut className="h-4 w-4 shrink-0" aria-hidden />
        {isSigningOut ? t('signingOutLabel') : t('logoutLabel')}
      </button>
    </section>
  );
}
