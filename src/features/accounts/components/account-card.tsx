'use client';
import { useCurrency } from '@/providers/currency-provider';

import { memo } from 'react';
import { useTranslations } from 'next-intl';
import { Building2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Account } from '@/lib/types';
import { AccountTypeMap } from '@/lib/types';
import { resolveAccountLiquidity } from '@/lib/utils/account-classification';
import { Amount } from '@/components/ui/primitives/amount';
import { PlainListRow } from '@/components/ui/layout/plain-list-row';
import { RowCard } from '@/components/ui/layout/row-card';

interface AccountCardProps {
  account: Account;
  accountBalance: number;
  /** Tap / invio sulla riga: apre il conto. */
  onClick?: (() => void) | undefined;
  href?: string | undefined;
  className?: string | undefined;
  /**
   * `dashboard`: saldi positivi in tinta primary (home slider) così il verde non compete col totale.
   * In questa modalità niente swipe (conflitto collo scroll orizzontale).
   */
  balancePresentation?: 'default' | 'dashboard';
}

function accountSubtitle(
  account: Account,
  liquidityLabel: string,
  typeLabels: Partial<Record<keyof typeof AccountTypeMap, string>>
) {
  return `${typeLabels[account.type] || AccountTypeMap[account.type] || account.type} · ${liquidityLabel}`;
}

/**
 * AccountCard — consultazione del conto; modifica disponibile nel dettaglio.
 */
export const AccountCard = memo(function AccountCard({
  account,
  accountBalance,
  onClick,
  href,
  className,
  balancePresentation = 'default',
}: Readonly<AccountCardProps>) {
  const { format: formatCurrency } = useCurrency();

  const t = useTranslations('Accounts.Card');
  const isNegative = accountBalance < 0;
  const primaryValue = formatCurrency(Math.abs(accountBalance));
  const accountTypeLabels: Partial<Record<keyof typeof AccountTypeMap, string>> = {
    payroll: t('accountTypes.payroll'),
    savings: t('accountTypes.savings'),
    cash: t('accountTypes.cash'),
    investments: t('accountTypes.investments'),
  };
  const liquidity = resolveAccountLiquidity(account);
  const liquidityLabel = t(`liquidity.${liquidity}`);
  const subtitle = accountSubtitle(account, liquidityLabel, accountTypeLabels);
  const meta = isNegative ? `${subtitle} · ${t('debt')}` : subtitle;

  if (balancePresentation === 'dashboard') {
    return (
      <RowCard
        icon={<Building2 className="h-3.5 w-3.5" />}
        iconSize="xs"
        iconColor="primary"
        title={account.name}
        subtitle={subtitle}
        primaryValue={primaryValue}
        secondaryValue={isNegative ? t('debt') : undefined}
        amountVariant={isNegative ? 'destructive' : 'primary'}
        variant="regular"
        rightLayout="row"
        onClick={onClick}
        interactiveAriaLabel={
          onClick !== undefined || href !== undefined
            ? t('ariaOpenAccount', {
                name: account.name,
                purpose: subtitle,
                balance: formatCurrency(accountBalance),
              })
            : undefined
        }
        compact
        className={cn('min-w-45 shrink-0 px-3 w-max! py-0 sm:min-w-36!', className)}
        testId={`account-card-${account.id}`}
      />
    );
  }

  return (
    <PlainListRow
      href={href}
      title={account.name}
      meta={meta}
      onClick={onClick}
      ariaLabel={
        onClick !== undefined || href !== undefined
          ? t('ariaOpenAccount', {
              name: account.name,
              purpose: subtitle,
              balance: formatCurrency(accountBalance),
            })
          : undefined
      }
      testId={`account-card-${account.id}`}
      className={className}
    >
      <Amount type={isNegative ? 'expense' : 'balance'} size="md" emphasis="strong">
        {accountBalance}
      </Amount>
    </PlainListRow>
  );
});
