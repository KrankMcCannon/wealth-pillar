'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Amount } from '@/components/ui/primitives/amount';
import type { Budget } from '@/lib/types';

interface Props {
  budgets: Budget[];
  onCreate: () => void;
  onEdit: (id: string) => void;
}

export function BudgetDefinitionsSection({ budgets, onCreate, onEdit }: Props) {
  const t = useTranslations('Budgets.Page');
  const form = useTranslations('Budgets.FormModal');
  const locale = useLocale();

  return (
    <section aria-labelledby="budget-definitions-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="budget-definitions-heading" className="text-lg font-semibold">
          {t('savedDefinitions')}
        </h2>
        <button type="button" className="min-h-11 font-medium underline" onClick={onCreate}>
          {t('emptyState.createButton')}
        </button>
      </div>
      <p className="text-sm text-muted-foreground">{t('savedDefinitionsHint')}</p>
      <ul className="divide-y divide-border/40 border-y border-border/40">
        {budgets.map((budget) => (
          <li key={budget.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="wrap-break-word font-medium">{budget.description}</p>
              <p className="text-sm text-muted-foreground">
                <Amount type="neutral" size="sm" locale={locale}>
                  {budget.amount}
                </Amount>{' '}
                · {form(`fields.type.options.${budget.type}`)}
              </p>
            </div>
            <button
              type="button"
              className="min-h-11 shrink-0 rounded-md px-2 font-medium underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onEdit(budget.id)}
              aria-label={t('editSavedDefinition', { name: budget.description })}
            >
              {form('title.edit')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
