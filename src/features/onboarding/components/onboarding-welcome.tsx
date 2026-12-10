'use client';

import { focusModalOpener } from '@/lib/navigation/focus-modal-opener';
import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { parseAsString, useQueryState } from 'nuqs';
import { Link } from '@/i18n/routing';
import { useModalState } from '@/lib/navigation/url-state';
import { stitchHome, stitchSurface } from '@/styles/home-design-foundation';

const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function OnboardingWelcome({ fallback }: { fallback?: ReactNode }) {
  const titleId = useId();
  const t = useTranslations('OnboardingModal.welcome');
  const [welcome, setWelcome] = useQueryState('welcome', parseAsString);
  const { openModal } = useModalState();
  const fallbackRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const canInteract = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);

  useEffect(() => {
    if (welcome !== '1' && restoreFocus.current) {
      restoreFocus.current = false;
      fallbackRef.current?.querySelector<HTMLElement>('button, a[href]')?.focus();
    }
  }, [welcome]);

  if (welcome !== '1') {
    return (
      <div className="contents" ref={fallbackRef}>
        {fallback}
      </div>
    );
  }

  return (
    <section aria-labelledby={titleId} className={stitchHome.briefingPanel}>
      <h2 id={titleId} className={stitchHome.scanSectionTitle}>
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          disabled={!canInteract}
          className={stitchSurface.primaryCta}
          onClick={(event) => {
            focusModalOpener(event.currentTarget);
            openModal('transaction');
          }}
        >
          {t('record')}
        </button>
        <Link href="/budgets" className={stitchHome.viewAllLink}>
          {t('budgets')}
        </Link>
        <button
          type="button"
          disabled={!canInteract}
          className={stitchHome.viewAllLink}
          onClick={() => {
            restoreFocus.current = true;
            setWelcome(null).catch(() => {
              restoreFocus.current = false;
            });
          }}
        >
          {t('dismiss')}
        </button>
      </div>
    </section>
  );
}
