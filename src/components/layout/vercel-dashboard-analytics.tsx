'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';
import { sanitizeVercelPageView } from '@/lib/analytics/vercel-page-view';

function beforeSend(event: BeforeSendEvent) {
  const agent = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (agent.globalPrivacyControl === true || agent.doNotTrack === '1') return null;
  return sanitizeVercelPageView(event, window.location.origin);
}

export function VercelDashboardAnalytics() {
  return <Analytics beforeSend={beforeSend} debug={false} />;
}
