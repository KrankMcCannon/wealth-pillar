'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Link } from '@/i18n/routing';
import { useMounted } from '@/hooks/use-mounted';
import { stitchHome } from '@/styles/home-design-foundation';

export function HomeScopeRecovery({ unavailable }: { unavailable: boolean }) {
  const t = useTranslations('HomeContent');
  const router = useRouter();
  const mounted = useMounted();
  return (
    <section className={stitchHome.briefingPanel} aria-labelledby="home-scope-heading">
      <h2 id="home-scope-heading" className={stitchHome.scanSectionTitle}>
        {t(unavailable ? 'scopeUnavailable' : 'scopeNotFound')}
      </h2>
      <div className="flex flex-wrap gap-x-4">
        {unavailable ? (
          <button
            type="button"
            className={stitchHome.overviewLink}
            disabled={!mounted}
            onClick={() => router.refresh()}
          >
            {t('scopeRetry')}
          </button>
        ) : null}
        <Link href="/home" replace prefetch={false} className={stitchHome.overviewLink}>
          {t('scopeShowGroup')}
        </Link>
      </div>
    </section>
  );
}
