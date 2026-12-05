import type { ReactNode } from 'react';
import { authStyles } from '@/features/auth';
import { getTranslations } from 'next-intl/server';
import { SkipLink } from '@/components/layout/skip-link';

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations('BottomNav');
  return (
    <div className={authStyles.layout.container}>
      <SkipLink label={t('skipToContent')} />
      <main id="content-start" tabIndex={-1} className={authStyles.layout.main}>
        {children}
      </main>
      <footer className={authStyles.layout.footer}>
        <p className={authStyles.layout.footerText}>© 2026 Wealth Pillar</p>
      </footer>
    </div>
  );
}
