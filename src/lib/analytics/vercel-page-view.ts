import type { BeforeSendEvent } from '@vercel/analytics/next';

/** Fixed dashboard roots only; never let IDs, settings actions or auth URLs reach the collector. */
const DASHBOARD_ROOT =
  /^\/(?:it|en)\/(?:home|transactions|budgets|accounts|reports|investments|settings)\/?$/;

export function sanitizeVercelPageView(
  event: BeforeSendEvent,
  origin: string
): BeforeSendEvent | null {
  if (event.type !== 'pageview') return null;
  try {
    const url = new URL(event.url);
    if (url.origin !== origin || !DASHBOARD_ROOT.test(url.pathname)) return null;
    return { type: 'pageview', url: url.origin + url.pathname.replace(/\/$/, '') };
  } catch {
    return null;
  }
}

export function isVercelAnalyticsEnabled(env: Readonly<Record<string, string | undefined>>) {
  return env.VERCEL === '1' && env.VERCEL_ENV === 'production';
}
