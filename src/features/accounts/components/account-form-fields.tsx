'use client';

import type { UseFormReturn } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import type { User } from '@/lib/types';
import { defaultLiquidityForType } from '@/lib/utils/account-classification';
import {
  ModalCheckboxField,
  ModalMultiSelectField,
  ModalRadioField,
  ModalSelectField,
  ModalTextField,
  formModalStyles as s,
} from '@/components/form';

import type { AccountFormData, AccountFormInput } from './account-form-schema';

interface AccountFormFieldsProps {
  form: UseFormReturn<AccountFormInput, unknown, AccountFormData>;
  groupUsers: User[];
  currentUserId: string;
  shouldDisableUserField: boolean;
  isSubmitting: boolean;
  isEditMode: boolean;
  canRecover?: boolean;
}

export function AccountFormFields({
  form,
  groupUsers,
  currentUserId,
  shouldDisableUserField,
  isSubmitting,
  isEditMode,
  canRecover = false,
}: AccountFormFieldsProps) {
  const t = useTranslations('Accounts.FormModal');
  const { control, getFieldState, setValue, watch } = form;
  const accountType = watch('type');

  const accountTypes = [
    {
      value: 'payroll',
      label: t('accountTypes.payroll'),
    },
    {
      value: 'cash',
      label: t('accountTypes.cash'),
    },
    {
      value: 'investments',
      label: t('accountTypes.investments'),
    },
    {
      value: 'savings',
      label: t('accountTypes.savings'),
    },
  ] as const;

  const liquidityOptions = [
    { value: 'spendable', label: t('fields.liquidity.spendable') },
    { value: 'reserve', label: t('fields.liquidity.reserve') },
  ] as const;

  return (
    <div className={s.fieldStack}>
      <ModalTextField
        control={control}
        name="name"
        label={t('fields.name.label')}
        placeholder={t('fields.name.placeholder')}
        disabled={isSubmitting}
      />

      <ModalRadioField
        control={control}
        name="type"
        label={t('fields.type.label')}
        options={accountTypes}
        onValueChange={(value) => {
          const selected = accountTypes.find((option) => option.value === value)?.value;
          if (
            selected &&
            selected !== accountType &&
            !isEditMode &&
            !getFieldState('liquidity').isDirty
          ) {
            // Suggest liquidity for a new account whose owner has not chosen it.
            setValue('liquidity', defaultLiquidityForType(selected));
          }
        }}
        variant="cards"
        disabled={isSubmitting}
      />

      <ModalRadioField
        control={control}
        name="liquidity"
        label={t('fields.liquidity.label')}
        options={liquidityOptions}
        variant="segments"
        disabled={isSubmitting}
      />

      {groupUsers.length > 1 && !shouldDisableUserField ? (
        <ModalMultiSelectField
          control={control}
          name="user_ids"
          label={t('fields.owner.label')}
          options={groupUsers.map((u) => ({ value: u.id, label: u.name ?? '' }))}
          shape="rows"
          users={groupUsers}
          currentUserId={currentUserId}
          disabled={shouldDisableUserField || isSubmitting}
        />
      ) : null}

      {isEditMode && canRecover ? (
        <ModalSelectField
          control={control}
          name="recoveryManagerId"
          label={t('fields.recovery.label')}
          hint={t('fields.recovery.hint')}
          placeholder={t('fields.recovery.none')}
          options={[
            { value: 'none', label: t('fields.recovery.none') },
            ...groupUsers.map((user) => ({ value: user.id, label: user.name ?? '' })),
          ]}
          disabled={isSubmitting}
        />
      ) : null}

      {isEditMode ? (
        <ModalCheckboxField
          control={control}
          name="relinquishManagement"
          label={t('fields.relinquish')}
          disabled={isSubmitting}
        />
      ) : null}

      <ModalCheckboxField
        control={control}
        name="isDefault"
        label={t('fields.isDefault')}
        disabled={isSubmitting}
      />
    </div>
  );
}
