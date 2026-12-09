'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ConfirmationDialog } from '@/components/shared/confirmation-dialog';
import { withDeadline } from '@/lib/utils/with-deadline';
import { useDeleteLiveBudget } from '../hooks/use-delete-live-budget';

export function LiveBudgetDeleteDialog({
  budgetId,
  ownerId,
  onClose,
}: Readonly<{ budgetId: string; ownerId: string; onClose: () => void }>) {
  const t = useTranslations('Budgets.FormModal');
  const status = useTranslations('FormStatus');
  const common = useTranslations('Common');
  const deletion = useDeleteLiveBudget(budgetId, ownerId);
  const [step, setStep] = useState<'confirm' | 'verify' | 'retry' | 'rejected'>('confirm');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  async function submit() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await withDeadline(step === 'verify' ? deletion.verify() : deletion.remove());
      if (result.status === 'confirmed') onClose();
      else if (result.status === 'rejected') setStep('rejected');
      else setStep(step === 'verify' ? 'retry' : 'verify');
    } catch {
      setStep('verify');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <ConfirmationDialog
      isOpen
      onConfirm={submit}
      onCancel={() => {
        if (!pending.current) onClose();
      }}
      title={t('deleteDialogTitle')}
      message={
        step === 'confirm'
          ? t('deleteLiveConfirm')
          : step === 'rejected'
            ? status('error')
            : status('pending')
      }
      confirmText={
        step === 'verify'
          ? status('verifyOutcome')
          : step === 'retry'
            ? status('retry')
            : t('buttons.deleteBudget')
      }
      cancelText={
        step === 'verify' || step === 'retry' ? common('closeDialog') : t('buttons.cancel')
      }
      variant="destructive"
      isLoading={busy}
    />
  );
}
