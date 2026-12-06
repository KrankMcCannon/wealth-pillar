'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, HelpCircle } from 'lucide-react';
import type { OnboardingPayload } from '@/features/onboarding/types';
import { useOnboardingSubmission } from '@/features/auth/hooks/use-onboarding-submission';
import { onboardingStyles, getOnboardingProgressStyle } from '@/features/onboarding/styles';
import { OnboardingStepGroup } from './step-group';
import { OnboardingStepNavigation } from './step-navigation';
import { OnboardingStepProfile } from './step-profile';
import { useOnboardingWizard } from './use-onboarding-wizard';

export function OnboardingWizard() {
  const { submit } = useOnboardingSubmission();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleComplete = useCallback(
    async (payload: OnboardingPayload) => {
      setIsSubmitting(true);
      try {
        const result = await submit(payload);
        if (!result.ok) {
          throw new Error(result.error);
        }
      } finally {
        setIsSubmitting(false);
      }
    },
    [submit]
  );

  const wizard = useOnboardingWizard({ onComplete: handleComplete });
  const {
    t,
    steps,
    currentStep,
    groupName,
    setGroupName,
    groupDescription,
    setGroupDescription,
    accounts,
    localError,
    fieldErrors,
    validationAttempt,
    handleNext,
    handleBack,
    handleSubmit,
    accountTypeOptions,
    accountTypeDescriptions,
    updateAccountField,
    setAccountAsDefault,
    addAccount,
    removeAccount,
  } = wizard;

  const stepHeading = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const firstErrorId = Object.keys(fieldErrors)[0];
  const lastFocusedAttempt = useRef(0);
  useEffect(() => {
    if (!validationAttempt || !firstErrorId) return;
    if (lastFocusedAttempt.current === validationAttempt) return;
    lastFocusedAttempt.current = validationAttempt;
    const field = document.getElementById(firstErrorId);
    if (formRef.current?.contains(field)) field?.focus();
  }, [firstErrorId, validationAttempt]);
  useEffect(() => {
    if (validationAttempt === 0) lastFocusedAttempt.current = 0;
  }, [validationAttempt]);
  const previousStep = useRef(currentStep);
  useEffect(() => {
    if (previousStep.current !== currentStep) stepHeading.current?.focus();
    previousStep.current = currentStep;
  }, [currentStep]);

  const StepIcon = steps[currentStep]?.icon ?? HelpCircle;

  const renderCurrentStep = () => {
    if (currentStep === 0) {
      return (
        <OnboardingStepGroup
          t={t}
          loading={isSubmitting}
          nameError={fieldErrors.groupName}
          groupName={groupName}
          setGroupName={setGroupName}
          groupDescription={groupDescription}
          setGroupDescription={setGroupDescription}
        />
      );
    }
    if (currentStep === 1) {
      return (
        <OnboardingStepProfile
          t={t}
          loading={isSubmitting}
          accounts={accounts}
          fieldErrors={fieldErrors}
          accountTypeOptions={accountTypeOptions}
          accountTypeDescriptions={accountTypeDescriptions}
          updateAccountField={updateAccountField}
          setAccountAsDefault={setAccountAsDefault}
          addAccount={addAccount}
          removeAccount={removeAccount}
        />
      );
    }
    return null;
  };

  return (
    <form
      ref={formRef}
      className={onboardingStyles.container}
      onSubmit={async (event) => {
        event.preventDefault();
        if (isSubmitting) return;
        if (currentStep === steps.length - 1) await handleSubmit();
        else handleNext();
      }}
    >
      <header className={onboardingStyles.header.container}>
        <div className={onboardingStyles.header.content}>
          <div className={onboardingStyles.header.icon}>
            <StepIcon aria-hidden className={onboardingStyles.steps.icon} />
          </div>
          <div className="min-w-0 flex-1">
            <p className={onboardingStyles.header.meta}>
              {t('header.stepOf', { current: currentStep + 1, total: steps.length })}
            </p>
            <h1 ref={stepHeading} tabIndex={-1} className={onboardingStyles.header.title}>
              {steps[currentStep]?.title}
            </h1>
          </div>
        </div>
        <div className={onboardingStyles.header.progressTrack} aria-hidden>
          <div
            className={onboardingStyles.header.progressIndicator}
            style={getOnboardingProgressStyle(currentStep, steps.length)}
          />
        </div>
      </header>

      <div className={onboardingStyles.stepContent}>{renderCurrentStep()}</div>

      {localError && (
        <div className={onboardingStyles.alert} role="alert">
          <AlertCircle aria-hidden className={onboardingStyles.footer.buttonIcon} />
          <span>{localError}</span>
        </div>
      )}

      <OnboardingStepNavigation
        t={t}
        steps={steps}
        currentStep={currentStep}
        loading={isSubmitting}
        handleBack={handleBack}
      />
    </form>
  );
}
