'use client';

import { useTranslations } from 'next-intl';

export function SimulatorLoading() {
  const t = useTranslations('InvestmentsContent');

  return (
    <div className="flex min-h-32 flex-col gap-2 rounded-xl border border-border p-4">
      <h2 className="text-base font-semibold text-foreground">{t('tabs.sandbox')}</h2>
      <p role="status" className="text-sm text-muted-foreground">
        {t('tabLoading')}
      </p>
    </div>
  );
}
