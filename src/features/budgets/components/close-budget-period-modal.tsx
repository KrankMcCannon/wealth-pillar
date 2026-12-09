'use client';

import { useCallback, useMemo } from 'react';
import { z } from 'zod';
import { useLocale, useTranslations } from 'next-intl';
import type { UseFormReturn } from 'react-hook-form';
import { EntityFormModal, formModalStyles, useEntityFormSubmit } from '@/components/form';
import { ModalDateField } from '@/components/form/modal-fields';
import { ModalFooterActions } from '@/components/ui/modal-footer-actions';
import { closePeriodAction } from '@/features/budgets';
import { useRouter } from '@/i18n/routing';
import { todayDateString } from '@/lib/utils/date-utils';

export type CloseBudgetPeriodFormData = {
  end_date: string;
};

interface CloseBudgetPeriodModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  periodId: string;
  periodStartDate: string;
  onSuccess?: () => void;
}

function CloseBudgetPeriodFields({
  form,
  hint,
  endDateLabel,
}: Readonly<{
  form: UseFormReturn<CloseBudgetPeriodFormData>;
  hint: string;
  endDateLabel: string;
}>) {
  return (
    <>
      <p className="text-sm leading-relaxed text-modal-fg-muted">{hint}</p>
      <div className={formModalStyles.paddedBodyBleed}>
        <ModalDateField control={form.control} name="end_date" label={endDateLabel} required />
      </div>
    </>
  );
}

function CloseBudgetPeriodModal({
  isOpen,
  onClose,
  userId,
  periodId,
  periodStartDate,
  onSuccess,
}: Readonly<CloseBudgetPeriodModalProps>) {
  const t = useTranslations('Budgets.PeriodManager');
  const locale = useLocale();
  const router = useRouter();
  const today = todayDateString();

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  const refreshAfterSuccess = useCallback(() => {
    onSuccess?.();
    router.refresh();
  }, [onSuccess, router]);

  const schema = useMemo(
    () =>
      z.object({
        end_date: z
          .string()
          .min(1, t('errors.selectDate'))
          .refine(
            (value) => {
              return (
                /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= periodStartDate && value <= today
              );
            },
            { message: t('errors.selectDate') }
          ),
      }),
    [periodStartDate, t, today]
  );

  const defaultValues = useMemo(
    (): CloseBudgetPeriodFormData => ({
      end_date: today,
    }),
    [today]
  );

  const buildPayload = useCallback((data: CloseBudgetPeriodFormData) => data.end_date, []);

  const getSuccessToast = useCallback(
    () => ({
      title: t('closeCycleTitle'),
      description: t('closeCycleSuccess'),
    }),
    [t]
  );

  const handleSubmit = useEntityFormSubmit<CloseBudgetPeriodFormData, string, { id: string }>({
    refreshAfterUncertain: () => router.refresh(),
    submissionKey: `close-period:${userId}:${periodId}`,
    operationKinds: { create: 'closePeriodAction', update: 'closePeriodAction' },
    isEditMode: false,
    onClose: handleClose,
    buildPayload,
    createAction: (endDate, operationId) =>
      closePeriodAction(userId, periodId, endDate, locale, operationId),
    updateAction: async () => ({ data: null, error: t('errors.operationFailed') }),
    getSuccessToast,
    errorToast: { title: t('errors.operationFailed') },
    refreshAfterSuccess,
    unknownErrorMessage: t('errors.unknown'),
  });

  return (
    <EntityFormModal<CloseBudgetPeriodFormData>
      isOpen={isOpen}
      onClose={handleClose}
      title={t('closeCycleTitle')}
      schema={schema}
      defaultValues={defaultValues}
      resetValues={defaultValues}
      bodyClassName={formModalStyles.paddedBody}
      onSubmit={handleSubmit}
      footer={(_, isSubmitting) => (
        <ModalFooterActions
          variant="dual"
          cancelLabel={t('buttons.cancel')}
          submitLabel={t('buttons.closePeriod')}
          onCancel={handleClose}
          submitType="submit"
          isSubmitting={isSubmitting}
        />
      )}
    >
      {(form) => (
        <CloseBudgetPeriodFields
          form={form}
          hint={t('closeCycleHint')}
          endDateLabel={t('fields.endDate.label')}
        />
      )}
    </EntityFormModal>
  );
}

export default CloseBudgetPeriodModal;
