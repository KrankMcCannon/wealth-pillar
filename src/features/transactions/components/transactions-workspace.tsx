'use client';

import { useTransition, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { stitchPageTabs } from '@/styles/home-design-foundation';
import { usePageHeader } from '@/hooks/use-page-header';
import type { TransactionsTab } from '../utils/transactions-tab';

export function TransactionsWorkspace({
  tab,
  children,
}: Readonly<{
  tab: TransactionsTab;
  children: ReactNode;
}>) {
  const t = useTranslations('TransactionsContent');
  const search = useSearchParams();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  usePageHeader({ title: t('headerTitle') });

  function navigate(value: string) {
    const params = new URLSearchParams(search.toString());
    if (value === 'Recurrent') params.set('tab', value);
    else params.delete('tab');
    const query = params.toString();
    if (query === search.toString()) return;
    startTransition(() =>
      router.push(`/transactions${query ? `?${query}` : ''}`, { scroll: false })
    );
  }

  return (
    <Tabs value={tab} onValueChange={navigate} activationMode="manual" className="gap-0">
      <div className={stitchPageTabs.stickyBar}>
        <div className={`${stitchPageTabs.stickyStack} mx-auto max-w-5xl`}>
          <div className={stitchPageTabs.wrap}>
            <TabsList className={stitchPageTabs.list} aria-label={t('tabsAria')}>
              <TabsTrigger value="Transactions" className={stitchPageTabs.trigger}>
                {t('tabs.transactions')}
              </TabsTrigger>
              <TabsTrigger value="Recurrent" className={stitchPageTabs.trigger}>
                {t('tabs.recurrent')}
              </TabsTrigger>
            </TabsList>
          </div>
        </div>
        {pending && (
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-0.5 animate-pulse bg-primary motion-reduce:animate-none"
          />
        )}
      </div>
      {pending && (
        <p role="status" className="sr-only">
          {t('loadingView')}
        </p>
      )}
      {(['Transactions', 'Recurrent'] as const).map((pane) => (
        <TabsContent
          key={pane}
          value={pane}
          className="mt-0 min-w-0"
          aria-busy={pane === tab && pending ? true : undefined}
          inert={pane === tab && pending}
        >
          {pane === tab ? children : null}
        </TabsContent>
      ))}
    </Tabs>
  );
}
