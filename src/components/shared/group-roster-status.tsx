'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useGroupRoster } from '@/providers/user-provider';

export function GroupRosterStatus() {
  const roster = useGroupRoster();
  const t = useTranslations('GroupRoster');
  const [pending, setPending] = useState(false);
  if (!roster || roster.status === 'available' || roster.status === 'self') return null;
  return (
    <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <span>{t('unavailable')}</span>
      <button
        type="button"
        disabled={pending}
        className="underline"
        onClick={async () => {
          setPending(true);
          try {
            await roster.retry();
          } finally {
            setPending(false);
          }
        }}
      >
        {t('retry')}
      </button>
    </div>
  );
}
