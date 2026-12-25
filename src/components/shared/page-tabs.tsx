'use client';

import type { ReactNode } from 'react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib';
import { stitchPageTabs } from '@/styles/home-design-foundation';

export type PageTabItem = {
  value: string;
  label: ReactNode;
};

type PageTabsProps = {
  value: string;
  items: readonly PageTabItem[];
  ariaLabel: string;
  onValueChange?: (value: string) => void;
  className?: string;
  idPrefix?: string;
};

/** Capsule page switch — investments template, shared by dashboard pages. */
export function PageTabs({
  value,
  items,
  ariaLabel,
  onValueChange,
  className,
  idPrefix = 'page-tabs',
}: PageTabsProps) {
  return (
    <Tabs
      value={value}
      className={cn(stitchPageTabs.wrap, 'w-full', className)}
      {...(onValueChange ? { onValueChange } : {})}
    >
      <TabsList className={stitchPageTabs.list} aria-label={ariaLabel}>
        {items.map((item) => (
          <TabsTrigger
            key={item.value}
            value={item.value}
            id={`${idPrefix}-tab-${item.value}`}
            aria-controls={`${idPrefix}-panel-${item.value}`}
            className={stitchPageTabs.trigger}
          >
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** Panels can sit outside the sticky tab bar while retaining their ARIA relationship. */
export function PageTabPanel({
  value,
  active,
  idPrefix = 'page-tabs',
  children,
  className,
}: {
  value: string;
  active: boolean;
  idPrefix?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="tabpanel"
      id={`${idPrefix}-panel-${value}`}
      aria-labelledby={`${idPrefix}-tab-${value}`}
      hidden={!active}
      tabIndex={0}
      className={className}
    >
      {active ? children : null}
    </div>
  );
}

type PageTabsStickyProps = PageTabsProps & {
  leading?: ReactNode;
};

/** Sticky chrome from Investimenti: optional member chips, then the capsule switch. */
export function PageTabsSticky({ leading, ...tabs }: PageTabsStickyProps) {
  return (
    <div className={stitchPageTabs.stickyBar}>
      <div className={stitchPageTabs.stickyStack}>
        {leading ? <div className={stitchPageTabs.leading}>{leading}</div> : null}
        <PageTabs {...tabs} />
      </div>
    </div>
  );
}

export function PageTabsSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn(stitchPageTabs.wrap, 'w-full', className)} aria-hidden>
      <div className={stitchPageTabs.list}>
        <Skeleton className="h-9 w-full rounded-full" />
        <Skeleton className="h-9 w-full rounded-full" />
      </div>
    </div>
  );
}
