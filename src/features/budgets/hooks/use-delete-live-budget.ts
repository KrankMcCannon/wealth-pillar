'use client';

import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useFinancialCommand } from '@/hooks/use-financial-command';
import { toast } from '@/hooks/use-toast';
import { usePathname, useRouter } from '@/i18n/routing';
import { useReferenceDataStore } from '@/stores/reference-data-store';
import { deleteBudgetAction } from '../actions/budget-actions';

type DeletedBudget = NonNullable<Awaited<ReturnType<typeof deleteBudgetAction>>['data']>;

export function useDeleteLiveBudget(id: string | null, knownOwner?: string) {
  const t = useTranslations('Budgets.FormModal');
  const status = useTranslations('FormStatus');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const financialCommand = useFinancialCommand();
  const removeBudget = useReferenceDataStore((state) => state.removeBudget);
  const fromDetail = Boolean(id && pathname === `/budgets/${id}`);

  return useMemo(() => {
    function finish(deleted: DeletedBudget) {
      removeBudget(deleted.id);
      toast({
        title: t('toast.deletedTitle'),
        description: t('toast.deletedDescription'),
        variant: 'success',
      });
      if (fromDetail) {
        router.replace(knownOwner ? `/budgets?user=${encodeURIComponent(knownOwner)}` : '/budgets');
      } else {
        router.refresh();
      }
      return { status: 'confirmed' as const };
    }

    return {
      async remove() {
        if (!id) return { status: 'rejected' as const };
        try {
          // Keep the existing browser journal key shape across the release.
          const result = await financialCommand(
            'deleteBudgetAction',
            [id, locale, fromDetail],
            (operationId, [budgetId, language]) =>
              deleteBudgetAction(budgetId, language, operationId)
          );
          if (result.data) return finish(result.data);
          const uncertain = result.errorCode === 'OUTCOME_UNKNOWN';
          toast({
            title: t('toast.errorTitle'),
            description: uncertain ? status('pending') : (result.error ?? status('error')),
            variant: 'destructive',
          });
          return { status: uncertain ? ('uncertain' as const) : ('rejected' as const) };
        } catch {
          return { status: 'uncertain' as const };
        }
      },
      async verify() {
        if (!id) return { status: 'rejected' as const };
        const result = await financialCommand.verify<DeletedBudget>('deleteBudgetAction', [
          id,
          locale,
          fromDetail,
        ]);
        if (result.status !== 'committed') return { status: 'uncertain' as const };
        return result.result.data ? finish(result.result.data) : { status: 'rejected' as const };
      },
    };
  }, [financialCommand, fromDetail, id, knownOwner, locale, removeBudget, router, status, t]);
}
