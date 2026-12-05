import { describe, expect, it } from 'vitest';
import { requireMigrationEndpoint } from '../../../scripts/db/release-target';
import { projectFingerprint } from './deployment-target';

describe('migration target', () => {
  const productionRef = 'exampleabcdefghijklm';
  const validateProduction = (value: string) =>
    requireMigrationEndpoint(value, 'production', projectFingerprint(productionRef));
  const pooled = `postgresql://postgres.${productionRef}:test-password@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`;
  const direct = `postgresql://postgres:test-password@db.${productionRef}.supabase.co:5432/postgres`;

  it('accepts Session pooler and direct TLS endpoints for this project', () => {
    expect(validateProduction(pooled)).toBe(pooled);
    expect(validateProduction(direct)).toBe(direct);
  });

  it.each([
    pooled.replace(':5432', ':6543'),
    pooled.replace(productionRef, 'x'.repeat(20)),
    pooled.replace('postgres.', 'pool_user.'),
    pooled.replace('pooler.supabase.com', 'pooler.supabase.com.example.org'),
    pooled + '?sslmode=disable',
    pooled + '?sslmode=require&sslmode=require',
    pooled + '?options=-c%20role=postgres',
    pooled + '#fragment',
    pooled.replace('test-password', '[YOUR-PASSWORD]'),
    'postgres://postgres:test-password@127.0.0.1/wealth_pillar_test',
  ])('refuses incorrect production endpoints without echoing credentials', (url) => {
    expect(() => validateProduction(url)).toThrow();
    try {
      validateProduction(url);
    } catch (error) {
      expect(String(error)).not.toContain('test-password');
    }
  });

  it('local mode requires a purpose-named loopback database', () => {
    const local = 'postgres://postgres@127.0.0.1:5440/wealth_pillar_test';
    expect(requireMigrationEndpoint(local, 'local')).toBe(local);
    expect(() => requireMigrationEndpoint(pooled, 'local')).toThrow();
    expect(() =>
      requireMigrationEndpoint(local.replace('wealth_pillar_test', 'postgres'), 'local')
    ).toThrow();
  });
});
