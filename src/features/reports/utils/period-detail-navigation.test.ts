import { describe, expect, it } from 'vitest';
import {
  buildPeriodDetailHref,
  isPeriodDetailSection,
  periodDetailView,
} from './period-detail-navigation';

describe('period detail navigation', () => {
  it('keeps the normal overview and honors legacy contribution deep links', () => {
    expect(periodDetailView(undefined, {})).toBe('overview');
    expect(periodDetailView(undefined, { category: 'food' })).toBe('activity');
    expect(periodDetailView(undefined, { cursor: 'bad-without-category' })).toBe('activity');
    expect(periodDetailView('comparison', { category: 'food' })).toBe('comparison');
    expect(isPeriodDetailSection('invented')).toBe(false);
  });

  it('keeps the report dates, member and original route when opening and paging activity', () => {
    const query = 'preset=custom&customStart=2026-01-01&customEnd=2026-01-31&member=ada';
    const origin = '/budgets/history?user=ada&before=2026-01-01';
    const url = new URL(
      buildPeriodDetailHref('cycle-id', 'activity', query, origin, {
        category: 'home & bills',
        cursor: 'opaque+/=',
      }),
      'https://test.local'
    );
    expect(url.pathname).toBe('/reports/periods/cycle-id/activity');
    expect([...url.searchParams]).toEqual([
      ['preset', 'custom'],
      ['customStart', '2026-01-01'],
      ['customEnd', '2026-01-31'],
      ['member', 'ada'],
      ['from', origin],
      ['category', 'home & bills'],
      ['cursor', 'opaque+/='],
    ]);
    expect(url.hash).toBe('#budget-contributions');
    expect(buildPeriodDetailHref('cycle-id', 'overview', query, origin)).not.toContain('category=');
  });

  it('does not preserve an untrusted external return URL', () => {
    expect(
      buildPeriodDetailHref('cycle-id', 'snapshot', 'from=%2F%2Fexample.com', '//example.net')
    ).toBe('/reports/periods/cycle-id/snapshot');
  });
});
