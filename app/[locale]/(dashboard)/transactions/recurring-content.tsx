'use client';

import { use, useEffect, useTransition } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { HomeDashboardMain } from '@/components/layout';
import { Button } from '@/components/ui';
import UserSelector from '@/components/shared/user-selector';
import type { User } from '@/lib/types';
import { useRouter } from '@/i18n/routing';
import { useModalState } from '@/lib/navigation/url-state';
import { financialDateTime } from '@/lib/utils/financial-date';
import { useRecurringEditStore } from '@/features/recurring/stores/recurring-edit-store';
import { RecurringLedger } from '@/features/transactions/components/recurring-ledger';
import type { RecurringLedgerData } from '@/server/use-cases/pages/recurring-ledger-page.use-case';

export function RecurringContent({
  data,
  selectedUserId,
  currentUser,
  groupUsers,
}: Readonly<{
  data: Promise<RecurringLedgerData | null>;
  selectedUserId: string | undefined;
  currentUser: Pick<User, 'role'>;
  groupUsers: Pick<User, 'id' | 'name'>[];
}>) {
  const result = use(data);
  const day = result?.day;
  const t = useTranslations('TransactionsContent');
  const { openModal } = useModalState();
  const router = useRouter();
  const search = useSearchParams();
  const [pending, startTransition] = useTransition();
  const setSeed = useRecurringEditStore((state) => state.setSeed);

  useEffect(() => {
    if (!day) return;
    const now = financialDateTime(new Date());
    const midnight = now.plus({ days: 1 }).startOf('day');
    let refreshed = false;
    const refreshIfNewDay = () => {
      if (!refreshed && financialDateTime(new Date()).toISODate() !== day) {
        refreshed = true;
        router.refresh();
      }
    };
    const timer = window.setTimeout(
      refreshIfNewDay,
      Math.max(1000, midnight.toMillis() - now.toMillis() + 100)
    );
    document.addEventListener('visibilitychange', refreshIfNewDay);
    refreshIfNewDay();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refreshIfNewDay);
    };
  }, [day, router]);

  if (!result) {
    return (
      <HomeDashboardMain id="main-transactions" ariaBusy={pending}>
        <p role="alert" className="text-sm text-destructive">
          {t('recurrentLoadError')}
        </p>
        <Button
          className="min-h-11 self-start"
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => startTransition(() => router.refresh())}
        >
          {pending ? t('Ledger.recurringLoading') : t('retry')}
        </Button>
      </HomeDashboardMain>
    );
  }
  const { series, accountNames } = result;

  return (
    <div aria-busy={pending || undefined}>
      {groupUsers.length > 1 && (
        <div className="mx-auto min-w-0 w-full max-w-5xl px-4 pt-2">
          <UserSelector
            hideTitle
            currentUser={currentUser}
            users={groupUsers}
            value={selectedUserId ?? 'all'}
            onChange={(value) => {
              const params = new URLSearchParams(search.toString());
              if (value === 'all') params.delete('user');
              else params.set('user', value);
              startTransition(() => router.push(`/transactions?${params}`, { scroll: false }));
            }}
          />
        </div>
      )}
      <RecurringLedger
        referenceDay={result.day}
        series={series}
        accountNames={accountNames}
        selectedUserId={selectedUserId}
        onCreateRecurringSeries={() => openModal('recurring')}
        onEditRecurringSeries={(item) => {
          setSeed(item);
          openModal('recurring', item.id);
        }}
      />
    </div>
  );
}
