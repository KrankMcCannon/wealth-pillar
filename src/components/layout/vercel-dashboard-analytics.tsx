'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import type { ComponentProps } from 'react';
import { sanitizeVercelPageView, sanitizeVercelVital } from '@/lib/analytics/vercel-page-view';

type Vital = Parameters<NonNullable<ComponentProps<typeof SpeedInsights>['beforeSend']>>[0];

function trackingAllowed() {
  const agent = navigator as Navigator & { globalPrivacyControl?: boolean };
  return agent.globalPrivacyControl !== true && agent.doNotTrack !== '1';
}

function beforeSendPageView(event: BeforeSendEvent) {
  return trackingAllowed() ? sanitizeVercelPageView(event, window.location.origin) : null;
}
function beforeSendVital(event: Vital) {
  return trackingAllowed() ? sanitizeVercelVital(event, window.location.origin) : null;
}

export function VercelDashboardAnalytics() {
  return (
    <>
      <Analytics beforeSend={beforeSendPageView} debug={false} />
      <SpeedInsights beforeSend={beforeSendVital} debug={false} />
    </>
  );
}
