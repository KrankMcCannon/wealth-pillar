import { describe, expect, it } from 'vitest';
import {
  isVercelAnalyticsEnabled,
  sanitizeVercelPageView,
  sanitizeVercelVital,
} from './vercel-page-view';

const origin = 'https://wealth.example.com';
const page = (path: string) => ({ type: 'pageview' as const, url: origin + path });

describe('Vercel dashboard analytics', () => {
  it('only enables production Vercel deployments', () => {
    expect(isVercelAnalyticsEnabled({ VERCEL: '1', VERCEL_ENV: 'production' })).toBe(true);
    expect(isVercelAnalyticsEnabled({ VERCEL: '1', VERCEL_ENV: 'preview' })).toBe(false);
    expect(isVercelAnalyticsEnabled({ NETLIFY: 'true', CONTEXT: 'production' })).toBe(false);
    expect(isVercelAnalyticsEnabled({})).toBe(false);
  });

  it('removes all query and hash data before collecting an allowed page', () => {
    expect(
      sanitizeVercelPageView(
        page('/it/transactions/?q=synthetic-secret&account=private#item'),
        origin
      )
    ).toEqual(page('/it/transactions'));
    expect(sanitizeVercelPageView(page('/en/reports?user=synthetic'), origin)).toEqual(
      page('/en/reports')
    );
  });

  it.each([
    '/it/sign-in',
    '/it/auth/sso-callback',
    '/it/onboarding',
    '/it/accounts/private-id',
    '/en/budgets/private-id',
    '/it/settings/anything',
    '/it/transactions/people',
    '/api/webhooks/clerk',
  ])('does not collect %s', (path) =>
    expect(sanitizeVercelPageView(page(path), origin)).toBeNull()
  );

  it('drops custom events, malformed URLs and off-origin requests', () => {
    expect(sanitizeVercelPageView({ type: 'event', url: origin + '/it/home' }, origin)).toBeNull();
    expect(
      sanitizeVercelPageView({ type: 'pageview', url: 'not an absolute URL' }, origin)
    ).toBeNull();
    expect(
      sanitizeVercelPageView({ type: 'pageview', url: 'https://other.example/it/home' }, origin)
    ).toBeNull();
  });
});

it('strips filter data and a raw route from Speed Insights events', () => {
  const vital = {
    type: 'vital' as const,
    url: origin + '/it/transactions?q=private#item',
    route: '/it/transactions?user=private',
    metric: 'LCP',
    value: 130,
  };
  expect(sanitizeVercelVital(vital, origin)).toEqual({
    ...vital,
    url: origin + '/it/transactions',
    route: '/it/transactions',
  });
  expect(
    sanitizeVercelVital({ ...vital, url: origin + '/it/accounts/private-id' }, origin)
  ).toBeNull();
  expect(sanitizeVercelVital({ ...vital, url: origin + '/it/sign-in' }, origin)).toBeNull();
});
