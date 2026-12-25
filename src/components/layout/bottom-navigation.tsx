'use client';

import { useLinkStatus } from 'next/link';
import { useRef } from 'react';
import { prefetchDashboardDestination } from './dashboard-route-warmer';
import { Link, usePathname, useRouter } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { Home, CreditCard, Landmark, BarChart3, Wallet, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib';
import { stitchDashboardShell as shell } from '@/styles/home-design-foundation';

const NAV_ITEMS = [
  { href: '/home', icon: Home, labelKey: 'home' as const },
  { href: '/transactions', icon: CreditCard, labelKey: 'transactions' as const },
  { href: '/budgets', icon: Wallet, labelKey: 'budgets' as const },
  { href: '/accounts', icon: Landmark, labelKey: 'accounts' as const },
  { href: '/reports', icon: BarChart3, labelKey: 'reports' as const },
] as const;

export function BottomNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const prefetched = useRef(new Set<string>());
  function prepare(href: string) {
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection;
    prefetchDashboardDestination(
      href,
      pathname,
      (path) => router.prefetch(path),
      prefetched.current,
      Boolean(
        connection?.saveData ||
        connection?.effectiveType === '2g' ||
        connection?.effectiveType === 'slow-2g'
      )
    );
  }
  const t = useTranslations('BottomNav');

  return (
    <nav className={cn(shell.bottomBar, shell.bottomBarPad)} aria-label={t('ariaNav')}>
      <div className={shell.bottomNav}>
        {NAV_ITEMS.map((item) => {
          const isCurrent = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const label = t(item.labelKey);

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              onPointerEnter={() => prepare(item.href)}
              onFocus={() => prepare(item.href)}
              className={shell.bottomNavItem}
              aria-current={pathname === item.href ? 'page' : isCurrent ? 'location' : undefined}
              title={label}
            >
              <BottomNavItemChrome Icon={item.icon} label={label} isCurrent={isCurrent} />
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function BottomNavItemChrome({
  Icon,
  label,
  isCurrent,
}: Readonly<{
  Icon: LucideIcon;
  label: string;
  isCurrent: boolean;
}>) {
  const { pending } = useLinkStatus();
  return (
    <>
      <span
        className={cn(
          'relative',
          shell.bottomNavIconWell,
          isCurrent && shell.bottomNavIconWellActive
        )}
        aria-busy={pending || undefined}
      >
        <Icon className={shell.bottomNavIcon} aria-hidden />
        {pending ? (
          <span
            className="absolute right-0 top-0 size-2 rounded-full bg-primary ring-2 ring-background"
            aria-hidden
          />
        ) : null}
      </span>
      <span className={cn(shell.bottomNavLabel, isCurrent && shell.bottomNavLabelActive)}>
        {label}
      </span>
    </>
  );
}
