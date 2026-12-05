/**
 * AccountsList — Home-density rows grouped by how the money is used.
 */

'use client';

import { useTranslations } from 'next-intl';
import type { Account } from '@/lib';
import { AccountCard } from './account-card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  stitchHome,
  stitchRecurring,
  stitchSurface,
  stitchTransactions,
} from '@/styles/home-design-foundation';
import { isSpendableAccount } from '@/lib/utils/account-classification';

function AccountCardSkeletonRow() {
  return (
    <div className={stitchHome.plainRow}>
      <div className="min-w-0 flex-1 flex flex-col gap-1.5">
        <Skeleton className="h-4 w-[55%]" />
        <Skeleton className="h-3 w-20" />
      </div>
      <Skeleton className="h-4 w-16 shrink-0" />
    </div>
  );
}

interface AccountsListProps {
  accounts: Account[];
  accountBalances: Record<string, number>;
  accountHref: (account: Account) => string;
  onAddAccount?: () => void;
  isLoading?: boolean;
}

export const AccountsList = ({
  accounts,
  accountBalances,
  accountHref,
  onAddAccount,
  isLoading = false,
}: Readonly<AccountsListProps>) => {
  const t = useTranslations('Accounts.List');
  const tContent = useTranslations('Accounts.Content');
  const isInitialLoading = isLoading && (!accounts || accounts.length === 0);

  if (isInitialLoading) {
    return (
      <ul className={stitchHome.plainList}>
        {['skeleton-1', 'skeleton-2', 'skeleton-3'].map((id) => (
          <li key={id}>
            <AccountCardSkeletonRow />
          </li>
        ))}
      </ul>
    );
  }

  if (accounts.length === 0) {
    return (
      <div className={stitchRecurring.emptyState} role="status" aria-live="polite">
        <p className={stitchRecurring.emptyTitle}>{t('empty.title')}</p>
        {onAddAccount ? (
          <div className={stitchRecurring.emptyActions}>
            <button type="button" onClick={onAddAccount} className={stitchSurface.primaryCta}>
              {tContent('addAccountCta')}
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  const groups = [
    { heading: 'dailyHeading', accounts: accounts.filter(isSpendableAccount) },
    {
      heading: 'reserveHeading',
      accounts: accounts.filter((account) => !isSpendableAccount(account)),
    },
  ] as const;

  return (
    <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 md:[&>section:only-child]:col-span-2">
      {groups.map((group) => {
        if (!group.accounts.length) return null;
        const headingId = `accounts-${group.heading}`;
        return (
          <section
            key={group.heading}
            className="flex min-w-0 flex-col gap-1.5"
            aria-labelledby={headingId}
          >
            <h2 id={headingId} className={stitchTransactions.dayHeaderTitle}>
              {t(group.heading)}
            </h2>
            <ul className={stitchHome.plainList}>
              {group.accounts.map((account) => {
                const accountBalance = accountBalances[account.id] ?? 0;

                return (
                  <li key={account.id}>
                    <AccountCard
                      account={account}
                      accountBalance={accountBalance}
                      href={accountHref(account)}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

export default AccountsList;
