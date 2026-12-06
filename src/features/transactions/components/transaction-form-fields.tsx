'use client';

import { useMemo } from 'react';
import { useWatch, type UseFormReturn } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import type { Account, Category, TransactionType, User } from '@/lib/types';
import {
  ModalAmountField,
  ModalCategoryField,
  ModalDateField,
  ModalRadioField,
  ModalSelectField,
  ModalTextField,
  formModalStyles as s,
} from '@/components/form';
import { toSelectOptions, sortSelectOptions } from '@/components/form/form-select';
import { accountSelectLabel } from '../utils/transfer-destinations';
import type { CategoryPickerStep } from '@/components/form/category-picker';

export type TransactionFormData = {
  description: string;
  amount: string;
  type: TransactionType;
  category: string;
  date: string;
  user_id: string;
  account_id: string;
  to_account_id?: string | undefined;
};

interface TransactionFormFieldsProps {
  form: UseFormReturn<TransactionFormData>;
  groupUsers: User[];
  categories: Category[];
  filteredAccounts: Account[];
  destinationAccounts: Account[];
  shouldDisableUserField: boolean;
  fixedUserLabel?: string | undefined;
  isSubmitting: boolean;
  allowTransfers?: boolean;
  accountDisabled?: boolean;
  categoryPickerStep?: CategoryPickerStep | undefined;
}

export function TransactionFormFields({
  form,
  groupUsers,
  categories,
  filteredAccounts,
  destinationAccounts,
  shouldDisableUserField,
  fixedUserLabel,
  isSubmitting,
  allowTransfers = true,
  accountDisabled = false,
  categoryPickerStep,
}: TransactionFormFieldsProps) {
  const t = useTranslations('Transactions.FormModal');
  const { control } = form;
  const watchedType = useWatch({ control, name: 'type' });

  const typeOptions = useMemo(
    () => [
      { value: 'expense', label: t('typeOptions.expense') },
      { value: 'income', label: t('typeOptions.income') },
      ...(allowTransfers ? [{ value: 'transfer', label: t('typeOptions.transfer') }] : []),
    ],
    [t, allowTransfers]
  );

  const accountOptions = useMemo(
    () =>
      sortSelectOptions(
        toSelectOptions(
          filteredAccounts,
          (a) => a.id,
          (a) => a.name
        )
      ),
    [filteredAccounts]
  );

  const destinationOptions = useMemo(
    () =>
      sortSelectOptions(
        toSelectOptions(
          destinationAccounts,
          (a) => a.id,
          (a) => accountSelectLabel(a, groupUsers)
        )
      ),
    [destinationAccounts, groupUsers]
  );

  const userOptions = useMemo(
    () => sortSelectOptions(groupUsers.map((u) => ({ value: u.id, label: u.name ?? '' }))),
    [groupUsers]
  );

  return (
    <>
      <ModalAmountField
        inputCurrency="EUR"
        control={control}
        name="amount"
        label={t('fields.amount.label')}
        disabled={isSubmitting}
        placeholder={t('fields.amount.placeholder')}
      />

      <ModalRadioField
        control={control}
        name="type"
        label={t('fields.type.label')}
        options={typeOptions}
        variant="segments"
        disabled={isSubmitting}
      />

      <div className={s.fieldStack}>
        <ModalCategoryField
          control={control}
          name="category"
          categories={categories}
          pickerStep={categoryPickerStep}
          label={t('fields.category.label')}
          placeholder={t('fields.category.placeholder')}
          disabled={isSubmitting}
        />

        <ModalTextField
          control={control}
          name="description"
          layout="plain"
          label={t('fields.description.label')}
          placeholder={t('fields.description.placeholder')}
          disabled={isSubmitting}
        />
      </div>
      <fieldset className={s.choice.fieldset}>
        <legend className={s.choice.legend}>
          {t(watchedType === 'transfer' ? 'fields.transferContextLabel' : 'fields.contextLabel')}
        </legend>
        <div className={s.fieldStack}>
          {userOptions.length > 1 && !shouldDisableUserField ? (
            <ModalSelectField
              control={control}
              name="user_id"
              label={t('fields.user.label')}
              options={userOptions}
              placeholder={t('fields.user.placeholder')}
              disabled={shouldDisableUserField || isSubmitting}
            />
          ) : fixedUserLabel ? (
            <dl className="flex min-w-0 justify-between gap-3 px-4 py-3 text-sm">
              <dt className="shrink-0 text-muted-foreground">{t('fields.user.label')}</dt>
              <dd className="min-w-0 break-words text-right">{fixedUserLabel}</dd>
            </dl>
          ) : null}
          <ModalSelectField
            control={control}
            name="account_id"
            label={t(
              watchedType === 'transfer' ? 'fields.sourceAccount.label' : 'fields.accountLabel'
            )}
            options={accountOptions}
            placeholder={t('fields.sourceAccount.placeholder')}
            disabled={isSubmitting || accountDisabled}
          />

          {watchedType === 'transfer' ? (
            <ModalSelectField
              control={control}
              name="to_account_id"
              label={t('fields.destinationAccount.label')}
              options={destinationOptions}
              placeholder={t('fields.destinationAccount.placeholder')}
              disabled={isSubmitting}
            />
          ) : null}

          <ModalDateField control={control} name="date" label={t('fields.date.label')} required />
        </div>
      </fieldset>
    </>
  );
}
