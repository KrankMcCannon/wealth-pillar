import type { BeforeSendEvent } from '@vercel/analytics/next';

/** Fixed dashboard roots only; never let IDs, settings actions or auth URLs reach the collector. */
const DASHBOARD_ROOT =
  /^\/(?:it|en)\/(?:home|transactions|budgets|accounts|reports|investments|settings)\/?$/;

function sanitizeDashboardUrl(value: string, origin: string) {
  try {
    const url = new URL(value);
    if (url.origin !== origin || !DASHBOARD_ROOT.test(url.pathname)) return null;
    const route = url.pathname.replace(/\/$/, '');
    return { url: url.origin + route, route };
  } catch {
    return null;
  }
}

export function sanitizeVercelPageView(
  event: BeforeSendEvent,
  origin: string
): BeforeSendEvent | null {
  if (event.type !== 'pageview') return null;
  const safe = sanitizeDashboardUrl(event.url, origin);
  return safe ? { type: 'pageview', url: safe.url } : null;
}

export function sanitizeVercelVital<T extends { type: 'vital'; url: string; route?: string }>(
  event: T,
  origin: string
): T | null {
  const safe = sanitizeDashboardUrl(event.url, origin);
  return safe ? { ...event, ...safe } : null;
}

export function isVercelAnalyticsEnabled(env: Readonly<Record<string, string | undefined>>) {
  return env.VERCEL === '1' && env.VERCEL_ENV === 'production';
}
