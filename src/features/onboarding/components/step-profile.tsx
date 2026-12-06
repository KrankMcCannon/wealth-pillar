'use client';

import { PlusCircle, Star, Trash2 } from 'lucide-react';
import { Button, Field, FieldLabel, Input } from '@/components/ui';
import { ChoiceRadios } from '@/components/form/modal-fields';
import type { OnboardingFormAccount } from '@/features/onboarding/types';
import { onboardingStyles } from '@/features/onboarding/styles';
import type { OnboardingWizardApi } from './use-onboarding-wizard';

export type OnboardingStepProfileProps = {
  t: OnboardingWizardApi['t'];
  loading: boolean;
  accounts: OnboardingFormAccount[];
  fieldErrors: Readonly<Record<string, string>>;
  accountTypeOptions: OnboardingWizardApi['accountTypeOptions'];
  accountTypeDescriptions: OnboardingWizardApi['accountTypeDescriptions'];
  updateAccountField: OnboardingWizardApi['updateAccountField'];
  setAccountAsDefault: OnboardingWizardApi['setAccountAsDefault'];
  addAccount: OnboardingWizardApi['addAccount'];
  removeAccount: OnboardingWizardApi['removeAccount'];
};

export function OnboardingStepProfile({
  t,
  loading,
  accounts,
  fieldErrors,
  accountTypeOptions,
  updateAccountField,
  setAccountAsDefault,
  addAccount,
  removeAccount,
}: Readonly<OnboardingStepProfileProps>) {
  return (
    <div className={onboardingStyles.form.section}>
      {accounts.map((account, index) => {
        const nameId = `account-name-${account.id}`;
        const nameError = fieldErrors[nameId];
        return (
          <div key={account.id} className={onboardingStyles.card}>
            <div className={onboardingStyles.cardHeader}>
              <div className={onboardingStyles.accounts.labelRow}>
                <p className={onboardingStyles.cardTitle}>
                  {t('fields.accounts.cardTitle', { index: index + 1 })}
                </p>

                {accounts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setAccountAsDefault(index)}
                    className={`${onboardingStyles.accounts.defaultToggle} ${
                      account.isDefault
                        ? onboardingStyles.accounts.defaultActive
                        : onboardingStyles.accounts.defaultInactive
                    }`}
                    aria-pressed={account.isDefault}
                    aria-label={
                      account.isDefault
                        ? t('fields.accounts.defaultAccountTitle')
                        : t('fields.accounts.setDefaultTitle')
                    }
                    disabled={loading}
                  >
                    <Star
                      className={`${onboardingStyles.accounts.defaultIcon} ${account.isDefault ? onboardingStyles.accounts.defaultIconFilled : ''}`}
                    />
                    {account.isDefault ? <span>{t('fields.accounts.defaultBadge')}</span> : null}
                  </button>
                )}
              </div>

              {accounts.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeAccount(index)}
                  className={onboardingStyles.deleteButton}
                  aria-label={t('fields.accounts.removeAccountAria', { index: index + 1 })}
                  disabled={loading}
                >
                  <Trash2 className={onboardingStyles.accounts.deleteIcon} />
                </button>
              )}
            </div>
            <Field>
              <FieldLabel htmlFor={nameId}>{t('fields.accounts.nameLabel')}</FieldLabel>
              <Input
                id={nameId}
                aria-invalid={Boolean(nameError) || undefined}
                aria-describedby={nameError ? nameId + '-error' : undefined}
                value={account.name}
                onChange={(e) => updateAccountField(index, 'name', e.target.value)}
                placeholder={t('fields.accounts.namePlaceholder')}
                disabled={loading}
                className={onboardingStyles.input}
              />
              {nameError ? (
                <p id={nameId + '-error'} className="text-sm text-expense">
                  {nameError}
                </p>
              ) : null}
            </Field>
            <ChoiceRadios
              name={`account-type-${account.id}`}
              value={account.type}
              onChange={(value) => updateAccountField(index, 'type', value)}
              label={t('fields.accounts.typeLabel')}
              variant="cards"
              padded={false}
              disabled={loading}
              options={accountTypeOptions.map((option) => ({
                value: option.value,
                label: option.label,
              }))}
            />
          </div>
        );
      })}
      {fieldErrors['add-onboarding-account'] ? (
        <p id="no-onboarding-account" className="text-sm text-expense">
          {fieldErrors['add-onboarding-account']}
        </p>
      ) : null}
      <Button
        type="button"
        id="add-onboarding-account"
        aria-describedby={
          fieldErrors['add-onboarding-account'] ? 'no-onboarding-account' : undefined
        }
        onClick={addAccount}
        disabled={loading}
        className={onboardingStyles.addButton}
      >
        <PlusCircle className={onboardingStyles.accounts.addIcon} /> {t('buttons.addAccount')}
      </Button>
    </div>
  );
}
