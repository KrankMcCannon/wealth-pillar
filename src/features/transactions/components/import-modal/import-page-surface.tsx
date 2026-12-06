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

  return (
    <HomeDashboardMain id="main-transactions-import">
      <Link
        href={backHref}
        prefetch={false}
        className={`${stitchHome.overviewLink} self-start`}
        onNavigate={(event) => {
          if (busy || (hasDraft && !window.confirm(t('page.discard')))) event.preventDefault();
        }}
      >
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
