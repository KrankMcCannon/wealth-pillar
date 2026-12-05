import { describe, expect, it } from 'vitest';
import {
  expectedDeploymentFingerprint,
  projectFingerprint,
  requireRuntimeTarget,
  supabaseRuntimeProject,
} from './deployment-target';

const prod = 'abcdefghijklmnopqrst';
const other = 'zyxwvutsrqponmlkjihg';
const direct = (ref: string) => `postgres://pool_user:fake@db.${ref}.supabase.co:5432/postgres`;
const env = { WP_PRODUCTION_SUPABASE_REF: prod };

describe('Netlify deployment database contract', () => {
  it('pins production without requiring a second Supabase project', () => {
    const expected = expectedDeploymentFingerprint({ ...env, CONTEXT: 'production' });
    const pooled = `postgres://pool_user.${prod}:fake@eu-west-1.pooler.supabase.com:6543/postgres`;
    expect(requireRuntimeTarget(pooled, expected)).toBe(pooled);
    expect(requireRuntimeTarget(direct(prod), expected)).toBe(direct(prod));
    expect(() => requireRuntimeTarget(direct(other), expected)).toThrow('does not match');
    expect(expected).toBe(projectFingerprint(prod));
    expect(() => expectedDeploymentFingerprint({ CONTEXT: 'production' })).toThrow(
      'Configure WP_PRODUCTION_SUPABASE_REF'
    );
  });

  it('fails closed outside the production Netlify context even when a project is configured', () => {
    for (const context of ['deploy-preview', 'branch-deploy', 'dev', undefined]) {
      expect(() => expectedDeploymentFingerprint({ ...env, CONTEXT: context })).toThrow(
        'Public Netlify previews are disabled'
      );
    }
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

describe('Vercel deployment database contract', () => {
  const vercel = {
    ...env,
    VERCEL: '1',
    VERCEL_ENV: 'production',
    VERCEL_GIT_COMMIT_REF: 'master',
    WP_VERCEL_PRODUCTION_ENABLED: 'true',
  };
  it('pins the same approved target only for opted-in master production', () => {
    const expected = expectedDeploymentFingerprint(vercel);
    expect(requireRuntimeTarget(direct(prod), expected)).toBe(direct(prod));
    expect(() => requireRuntimeTarget(direct(other), expected)).toThrow('does not match');
    for (const change of [
      { VERCEL_ENV: 'preview', CONTEXT: 'production' },
      { WP_VERCEL_PRODUCTION_ENABLED: undefined },
      { VERCEL_GIT_COMMIT_REF: 'wrong' },
      { NETLIFY: 'true' },
    ]) {
      expect(() => expectedDeploymentFingerprint({ ...vercel, ...change })).toThrow('Vercel');
    }
  });
});
