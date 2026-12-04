import { describe, expect, it } from 'vitest';
import {
  expectedDeploymentFingerprint,
  projectFingerprint,
  requireRuntimeTarget,
  supabaseRuntimeProject,
} from './deployment-target';

const prod = 'abcdefghijklmnopqrst';
const preview = 'zyxwvutsrqponmlkjihg';
const direct = (ref: string) => `postgres://pool_user:fake@db.${ref}.supabase.co:5432/postgres`;
const env = {
  WP_PRODUCTION_SUPABASE_REF: prod,
  WP_PREVIEW_SUPABASE_REF: preview,
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_fake',
  CLERK_SECRET_KEY: 'sk_test_fake',
};

describe('Netlify deployment database contract', () => {
  it('distinguishes production from preview irrespective of direct or pooler routing', () => {
    const expected = expectedDeploymentFingerprint({ ...env, CONTEXT: 'deploy-preview' });
    const pooled = `postgres://pool_user.${preview}:fake@eu-west-1.pooler.supabase.com:6543/postgres`;
    expect(requireRuntimeTarget(pooled, expected)).toBe(pooled);
    expect(() => requireRuntimeTarget(direct(prod), expected)).toThrow('does not match');
    expect(requireRuntimeTarget(direct(prod), projectFingerprint(prod))).toBe(direct(prod));
    expect(expectedDeploymentFingerprint({ ...env, CONTEXT: 'production' })).toBe(
      projectFingerprint(prod)
    );
  });

  it('fails closed without independent refs, development Clerk, and a valid context', () => {
    const e = { ...env, CONTEXT: 'deploy-preview' };
    expect(() => expectedDeploymentFingerprint({ ...e, WP_PREVIEW_SUPABASE_REF: prod })).toThrow();
    expect(() => expectedDeploymentFingerprint({ ...e, WP_PREVIEW_SUPABASE_REF: '' })).toThrow();
    expect(() =>
      expectedDeploymentFingerprint({ ...e, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_live_fake' })
    ).toThrow();
    expect(() => expectedDeploymentFingerprint({ ...e, CONTEXT: 'dev' })).toThrow();
  });

  it('rejects spoofed endpoints, overrides, and privileged roles without logging a secret', () => {
    for (const url of [
      direct(prod).replace('supabase.co', 'supabase.co.example'),
      direct(prod).replace('pool_user', 'postgres'),
      direct(prod) + '?host=example',
      direct(prod) + '?user=postgres',
      direct(prod).replace(':5432', ':6530'),
    ]) {
      expect(() => supabaseRuntimeProject(url)).toThrow();
      try {
        supabaseRuntimeProject(url);
      } catch (error) {
        expect(String(error)).not.toContain(':fake@');
      }
    }
  });
});
