'use client';

import { useState, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { Link, useRouter } from '@/i18n/routing';
import { HomeDashboardMain } from '@/components/layout/home-dashboard-layout';
import { useMounted } from '@/hooks/use-mounted';
import { usePageHeader } from '@/hooks/use-page-header';
import { focusModalOpener } from '@/lib/navigation/focus-modal-opener';
import { stitchHome, stitchSettings, stitchSurface } from '@/styles/home-design-foundation';
import type { InvitationDirectory } from '@/server/use-cases/groups/invitation-directory.use-case';
import { InviteMemberModal } from './invite-member-modal';

const directoryHref = '/settings/invitations';

export function InvitationsDirectoryPage({
  groupId,
  currentUserId,
  isFirstPage,
  result,
}: Readonly<{
  groupId: string;
  currentUserId: string;
  isFirstPage: boolean;
  result: InvitationDirectory | null;
}>) {
  const t = useTranslations('InvitationsDirectory');
  const formatter = useFormatter();
  const router = useRouter();
  const mounted = useMounted();
  const [isOpen, setOpen] = useState(false);
  const [isRefreshing, startRefresh] = useTransition();
  usePageHeader({ title: t('title'), backHref: '/settings' });

  const onSaved = () => {
    startRefresh(() => {
      if (isFirstPage) router.refresh();
      else router.replace(directoryHref);
    });
  };

  return (
    <HomeDashboardMain id="main-settings-invitations">
      <div className="flex flex-col items-start gap-2">
        <button
          type="button"
          disabled={!mounted}
          className={`${stitchSurface.primaryCta} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-fit`}
          onClick={(event) => {
            focusModalOpener(event.currentTarget);
            setOpen(true);
          }}
        >
          <Plus className="size-4" aria-hidden /> {t('create')}
        </button>
        <p className="text-sm text-muted-foreground">{t('noEmail')}</p>
      </div>
      <section aria-labelledby="invitation-directory-title" aria-busy={isRefreshing || undefined}>
        <h2 id="invitation-directory-title" className="mb-2 text-base font-semibold">
          {t('pending')}
        </h2>
        {!result ? (
          <div className="text-sm">
            <p role="status">{t('unavailable')}</p>
            <button
              type="button"
              className={stitchHome.overviewLink}
              disabled={!mounted || isRefreshing}
              onClick={() => startRefresh(() => router.refresh())}
            >
              {t('retry')}
            </button>
          </div>
        ) : result.invitations.length ? (
          <ul
            className={`${stitchSettings.sectionCard} m-0 list-none divide-y divide-border/60 p-0`}
          >
            {result.invitations.map(({ id, email, expiresAt }) => (
              <li
                key={id}
                className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-3"
              >
                <span className="min-w-0 [overflow-wrap:anywhere] font-medium">{email}</span>
                <time dateTime={expiresAt} className="text-sm text-muted-foreground">
                  {t('expires', {
                    date: formatter.dateTime(new Date(expiresAt), {
                      dateStyle: 'medium',
                      timeZone: 'Europe/Rome',
                    }),
                  })}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {t(isFirstPage ? 'empty' : 'pageEmpty')}
          </p>
        )}
        {!isFirstPage || result?.next ? (
          <nav aria-label={t('pagination')} className="mt-1 flex flex-wrap gap-x-4">
            {!isFirstPage ? (
              <Link className={stitchHome.overviewLink} href={directoryHref} prefetch={false}>
                {t('first')}
              </Link>
            ) : null}
            {result?.next ? (
              <Link
                className={stitchHome.overviewLink}
                href={`${directoryHref}?before=${encodeURIComponent(result.next)}`}
                prefetch={false}
              >
                {t('older')}
              </Link>
            ) : null}
          </nav>
        ) : null}
      </section>
      {isOpen ? (
        <InviteMemberModal
          isOpen
          onClose={() => setOpen(false)}
          onSuccess={onSaved}
          groupId={groupId}
          currentUserId={currentUserId}
        />
      ) : null}
    </HomeDashboardMain>
  );
}
