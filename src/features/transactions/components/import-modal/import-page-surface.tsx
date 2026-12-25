'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { HomeDashboardMain } from '@/components/layout/home-dashboard-layout';
import { usePageHeader } from '@/hooks/use-page-header';
import { stitchHome } from '@/styles/home-design-foundation';

const stages = ['upload', 'mapping', 'preview', 'result'] as const;
export type ImportStep = (typeof stages)[number];

export function ImportPageSurface({
  stage,
  backHref,
  busy,
  hasDraft,
  children,
  footer,
}: Readonly<{
  stage: ImportStep | 'recovery';
  backHref: string;
  busy: boolean;
  hasDraft: boolean;
  children: ReactNode;
  footer: ReactNode;
}>) {
  const t = useTranslations('Transactions.ImportModal');
  usePageHeader({ title: t('title') });
  const titleRef = useRef<HTMLHeadingElement>(null);
  const lastStage = useRef(stage);
  useEffect(() => {
    if (lastStage.current !== stage) {
      lastStage.current = stage;
      titleRef.current?.focus();
    }
  }, [stage]);
  useEffect(() => {
    if (!hasDraft && !busy) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy, hasDraft]);

  useEffect(() => {
    if ((!hasDraft && !busy) || !window.navigation) return;
    const navigation = window.navigation;
    function guardTraversal(event: NavigateEvent) {
      // Only same-document traversals can be cancelled by the page. Full
      // document exits are covered by beforeunload.
      if (
        event.navigationType !== 'traverse' ||
        !event.destination.sameDocument ||
        !event.cancelable
      )
        return;
      if (busy || (hasDraft && !window.confirm(t('page.discard')))) event.preventDefault();
    }
    navigation.addEventListener('navigate', guardTraversal);
    return () => navigation.removeEventListener('navigate', guardTraversal);
  }, [busy, hasDraft, t]);

  useEffect(() => {
    if (!hasDraft && !busy) return;
    function guardNavigation(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute('download'))
        return;
      const destination = new URL(link.href, window.location.href);
      if (
        destination.origin !== window.location.origin ||
        destination.href === window.location.href
      )
        return;
      if (busy || (hasDraft && !window.confirm(t('page.discard')))) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    document.addEventListener('click', guardNavigation, true);
    return () => document.removeEventListener('click', guardNavigation, true);
  }, [busy, hasDraft, t]);

  return (
    <HomeDashboardMain id="main-transactions-import">
      <Link href={backHref} prefetch={false} className={`${stitchHome.overviewLink} self-start`}>
        {stage === 'result' ? t('page.viewLedger') : t('page.backToLedger')}
      </Link>
      {stage === 'recovery' ? null : (
        <ol aria-label={t('page.stepsLabel')} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {stages.map((item, index) => (
            <li
              key={item}
              aria-current={item === stage ? 'step' : undefined}
              className={item === stage ? 'font-semibold' : 'text-muted-foreground'}
            >
              {index + 1}. {t(`page.steps.${item}`)}
            </li>
          ))}
        </ol>
      )}
      <section aria-labelledby="import-stage-title" className="flex min-w-0 flex-col gap-4">
        <h2
          id="import-stage-title"
          ref={titleRef}
          tabIndex={-1}
          className="text-lg font-semibold focus-visible:outline-2 focus-visible:outline-ring"
        >
          {t(`page.headings.${stage}`)}
        </h2>
        {children}
        <div className="flex flex-wrap gap-2 [&_button]:min-h-11">{footer}</div>
      </section>
    </HomeDashboardMain>
  );
}
