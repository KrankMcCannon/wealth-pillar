'use client';

import { useMemo, useState, useCallback } from 'react';
import { Building2, Wallet } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { OnboardingPayload, OnboardingFormAccount } from '@/features/onboarding/types';

function createInitialWizardState(): {
  currentStep: number;
  groupName: string;
  groupDescription: string;
  accounts: OnboardingFormAccount[];
} {
  return {
    currentStep: 0,
    groupName: '',
    groupDescription: '',
    accounts: [{ id: crypto.randomUUID(), name: '', type: 'payroll', isDefault: true }],
  };
}

export type UseOnboardingWizardOptions = {
  onComplete: (data: OnboardingPayload) => Promise<void>;
};

export function useOnboardingWizard({ onComplete }: UseOnboardingWizardOptions) {
  const t = useTranslations('OnboardingModal');
  const initial = useMemo(() => createInitialWizardState(), []);

  const [currentStep, setCurrentStep] = useState(initial.currentStep);
  const [groupName, setGroupName] = useState(initial.groupName);
  const [groupDescription, setGroupDescription] = useState(initial.groupDescription);
  const [accounts, setAccounts] = useState<OnboardingFormAccount[]>(initial.accounts);
  const [localError, setLocalError] = useState<string | null>(null);
  const [validationAttempt, setValidationAttempt] = useState(0);

  const steps = useMemo(
    () => [
      {
        id: 'group',
        title: t('steps.group.title'),
        description: t('steps.group.description'),
        icon: Building2,
      },
      {
        id: 'accounts',
        title: t('steps.accounts.title'),
        description: t('steps.accounts.description'),
        icon: Wallet,
      },
    ],
    [t]
  );

  const accountTypeOptions = useMemo(
    () =>
      (['payroll', 'savings', 'cash', 'investments'] as const).map((value) => ({
        value,
        label: t(`accountTypes.${value}.label`),
      })),
    [t]
  );

  const accountTypeDescriptions = useMemo(
    () => ({
      payroll: t('accountTypes.payroll.description'),
      savings: t('accountTypes.savings.description'),
      cash: t('accountTypes.cash.description'),
      investments: t('accountTypes.investments.description'),
    }),
    [t]
  );

  const issues = useMemo(() => {
    const errors: Record<string, string> = {};
    if (currentStep === 0 && groupName.trim().length <= 1) {
      errors.groupName = t('errors.groupName');
    }
    if (currentStep === 1) {
      if (!accounts.length) errors['add-onboarding-account'] = t('errors.accountRequired');
      accounts.forEach((account, index) => {
        if (!account.name.trim()) {
          errors[`account-name-${account.id}`] = t('errors.accountName', { index: index + 1 });
        }
      });
    }
    return errors;
  }, [accounts, currentStep, groupName, t]);
  const canProceed = Object.keys(issues).length === 0;
  const fieldErrors = validationAttempt ? issues : {};

  const validateStep = useCallback(() => {
    setLocalError(null);
    if (canProceed) return true;
    setValidationAttempt((attempt) => attempt + 1);
    return false;
  }, [canProceed]);

  const handleNext = useCallback(() => {
    if (!validateStep()) return;
    setValidationAttempt(0);
    setCurrentStep((previous) => Math.min(previous + 1, steps.length - 1));
  }, [steps.length, validateStep]);

  const handleBack = useCallback(() => {
    setLocalError(null);
    setValidationAttempt(0);
    setCurrentStep((prev) => Math.max(prev - 1, 0));
  }, []);

  const buildOnboardingPayload = useCallback(
    (): OnboardingPayload => ({
      group: {
        name: groupName.trim(),
        description: groupDescription.trim(),
      },
      accounts: accounts.map((account) => ({
        name: account.name.trim(),
        type: account.type,
        isDefault: account.isDefault || false,
      })),
      budgets: [],
      budgetStartDay: 1,
    }),
    [groupName, groupDescription, accounts]
  );

  const handleSubmit = useCallback(async () => {
    if (!validateStep()) return;

    try {
      await onComplete(buildOnboardingPayload());
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : t('errors.saveFailed'));
    }
  }, [validateStep, onComplete, buildOnboardingPayload, t]);

  const updateAccountField = useCallback(
    (index: number, field: keyof OnboardingFormAccount, value: string) => {
      setAccounts((prev) =>
        prev.map((account, idx) => (idx === index ? { ...account, [field]: value } : account))
      );
    },
    []
  );

  const setAccountAsDefault = useCallback((index: number) => {
    setAccounts((prev) =>
      prev.map((account, idx) => ({
        ...account,
        isDefault: idx === index,
      }))
    );
  }, []);

  const addAccount = useCallback(() => {
    setAccounts((prev) => [
      ...prev,
      { id: crypto.randomUUID(), name: '', type: 'payroll', isDefault: false },
    ]);
  }, []);

  const removeAccount = useCallback((index: number) => {
    setAccounts((prev) => {
      if (prev.length <= 1) return prev;
      const updated = prev.filter((_, idx) => idx !== index);
      if (!prev[index]?.isDefault) return updated;
      return updated.map((account, idx) => ({ ...account, isDefault: idx === 0 }));
    });
  }, []);

  return {
    t,
    steps,
    currentStep,
    accountTypeOptions,
    accountTypeDescriptions,
    groupName,
    setGroupName,
    groupDescription,
    setGroupDescription,
    accounts,
    localError,
    canProceed,
    fieldErrors,
    validationAttempt,
    handleNext,
    handleBack,
    handleSubmit,
    updateAccountField,
    setAccountAsDefault,
    addAccount,
    removeAccount,
    buildOnboardingPayload,
  };
}

export type OnboardingWizardApi = ReturnType<typeof useOnboardingWizard>;
