'use client';

import React, { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { AuthCard, authStyles } from '@/features/auth';
import { Link } from '@/i18n/routing';
import { stitchSurface } from '@/styles/home-design-foundation';

export default function AuthError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}): React.JSX.Element {
  const t = useTranslations('Auth.error');

  useEffect(() => {
    console.error('[Auth Error]', { digest: error.digest });
  }, [error]);

  return (
    <div className={authStyles.page.wrapper}>
      <AuthCard title={t('title')} subtitle={t('subtitle')}>
        <div className={authStyles.errorPage.container}>
          <p className={authStyles.errorPage.description}>{t('fallbackMessage')}</p>
          <button type="button" onClick={() => retry()} className={stitchSurface.primaryCta}>
            {t('retry')}
          </button>
          <Button variant="ghost" asChild className="w-full">
            <Link href="/sign-in">{t('backToSignIn')}</Link>
          </Button>
        </div>
      </AuthCard>
    </div>
  );
}
