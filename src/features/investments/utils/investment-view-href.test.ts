import { describe, expect, it } from 'vitest';
import { investmentViewHref } from './investment-view-href';

const user = 'daa60cf8-aba8-41d8-9d79-730caf784399';
const origin = `/accounts?user=${user}`;

describe('investment destination URLs', () => {
  it('carries person, benchmark and originating accounts view to analysis and back', () => {
    const source = new URLSearchParams({
      from: origin,
      index: 'ivv',
      tab: 'sandbox',
      modal: 'investment',
    });
    const analysis = new URL(
      investmentViewHref('analysis', source, user, true),
      'http://fixture.test'
    );
    expect(analysis.pathname).toBe('/investments/analysis');
    expect(Object.fromEntries(analysis.searchParams)).toEqual({ user, index: 'IVV', from: origin });
    expect(investmentViewHref('overview', analysis.searchParams, user, true)).toBe(
      `/investments?user=${user}&index=IVV&from=${encodeURIComponent(origin)}`
    );
  });

  it('does not make a member filter or an external destination sticky', () => {
    expect(
      investmentViewHref('overview', new URLSearchParams({ from: '//example.net' }), user, false)
    ).toBe('/investments');
  });
});
