'use client';
import { useCurrency } from '@/providers/currency-provider';

import { Transaction } from '@/lib';

import { memo } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { Amount } from '@/components/ui/primitives/amount';
import { PlainListRow } from '@/components/ui/layout/plain-list-row';

interface TransactionRowProps {
  transaction: Transaction;
  onEditTransaction?: ((transaction: Transaction) => void) | undefined;
  getCategoryLabel: (key: string) => string;
  accountNames?: Record<string, string> | undefined;
  selectedAccountId?: string | undefined;
}

export const TransactionRow = memo(function TransactionRow({
  transaction,
  onEditTransaction,
  getCategoryLabel,
  accountNames,
  selectedAccountId,
}: TransactionRowProps) {
  const { format: formatCurrencyLocale } = useCurrency();

  const t = useTranslations('Transactions.Table');
  const locale = useLocale();
  const peer = Boolean(
    transaction.member_transfer_direction || transaction.member_transfer_recipient_id
  );
  const isOutgoing = transaction.member_transfer_direction
    ? transaction.member_transfer_direction === 'sent'
    : transaction.type === 'expense' ||
      (transaction.type === 'transfer' && selectedAccountId === transaction.account_id);
  const signedAmount = isOutgoing ? -Math.abs(transaction.amount) : Math.abs(transaction.amount);
  const amountLabel = formatCurrencyLocale(signedAmount, locale);
  const direction =
    !transaction.member_transfer_direction && transaction.type === 'transfer' && accountNames
      ? t('transferDirection', {
          from: accountNames[transaction.account_id] ?? t('accountFallback'),
          to: accountNames[transaction.to_account_id ?? ''] ?? t('accountFallback'),
        })
      : '';
  const meta = [
    transaction.member_transfer_direction
      ? t(`memberTransfer.${transaction.member_transfer_direction}`)
      : t(`movementType.${transaction.type}`),
    !peer && getCategoryLabel(transaction.category),
    direction || accountNames?.[transaction.account_id],
  ]
    .map((label) => (label || '').trim())
    .filter(
      (label, index, labels) =>
        label &&
        labels.findIndex(
          (other) => other.toLocaleLowerCase(locale) === label.toLocaleLowerCase(locale)
        ) === index
    )
    .join(' · ');

  return (
    <PlainListRow
      title={peer ? t('memberTransfer.title') : transaction.description}
      meta={meta}
      onClick={!peer && onEditTransaction ? () => onEditTransaction(transaction) : undefined}
      testId={`transaction-row-${transaction.id}`}
      ariaLabel={
        t('actions.editAria', {
          description: transaction.description,
          amount: amountLabel,
        }) + (meta ? ' · ' + meta : '')
      }
    >
      <span className="inline-flex items-baseline gap-0.5">
        {transaction.type === 'transfer' &&
        !transaction.member_transfer_direction &&
        (!selectedAccountId || selectedAccountId === 'all') ? (
          <span aria-hidden>↔</span>
        ) : !isOutgoing ? (
          <span aria-hidden>+</span>
        ) : null}
        <Amount
          type={
            transaction.type === 'income'
              ? 'income'
              : transaction.type === 'expense'
                ? 'expense'
                : 'neutral'
          }
          locale={locale}
          size="md"
          emphasis="strong"
        >
          {signedAmount}
        </Amount>
      </span>
    </PlainListRow>
  );
});

TransactionRow.displayName = 'TransactionRow';
