import { describe, expect, it, vi } from 'vitest';
import { prefetchDashboardDestination } from './dashboard-route-warmer';

describe('intent prefetch', () => {
  it('only requests the intended destination once and respects data saving', () => {
    const prefetch = vi.fn();
    const seen = new Set<string>();
    expect(prefetch).not.toHaveBeenCalled();
    prefetchDashboardDestination('/home', '/home', prefetch, seen);
    prefetchDashboardDestination('/reports', '/home', prefetch, seen, true);
    prefetchDashboardDestination('/reports', '/home', prefetch, seen);
    prefetchDashboardDestination('/reports', '/home', prefetch, seen);
    prefetchDashboardDestination('/unknown', '/home', prefetch, seen);
    expect(prefetch.mock.calls).toEqual([['/reports']]);
  });
});
