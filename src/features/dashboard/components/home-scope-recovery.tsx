'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { stitchHome } from '@/styles/home-design-foundation';

export function HomeScopeRecovery({
  unavailable,
  onChooseGroup,
}: {
  unavailable: boolean;
  onChooseGroup: () => void;
}) {
  const t = useTranslations('HomeContent');
  const router = useRouter();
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
            onClick={() => router.refresh()}
          >
            {t('scopeRetry')}
          </button>
        ) : null}
        <button type="button" className={stitchHome.overviewLink} onClick={onChooseGroup}>
          {t('scopeShowGroup')}
        </button>
      </div>
    </section>
  );
}
