export const DASHBOARD_WARM_HREFS = [
  '/home',
  '/transactions',
  '/budgets',
  '/investments',
  '/reports',
  '/settings',
  '/accounts',
] as const;

/** Prefetch only an intended destination, respecting data-saving connections. */
export function prefetchDashboardDestination(
  href: string,
  currentPath: string,
  prefetch: (href: string) => void,
  seen: Set<string>,
  saveData = false
) {
  if (
    saveData ||
    href === currentPath ||
    seen.has(href) ||
    !DASHBOARD_WARM_HREFS.some((route) => route === href)
  )
    return;
  seen.add(href);
  prefetch(href);
}
