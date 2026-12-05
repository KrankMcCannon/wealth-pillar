import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('deployment CLI rejects a production DSN in preview, before opening a connection', () => {
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/db/verify-deployment.ts'],
    {
      env: {
        ...process.env,
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        VERCEL_GIT_COMMIT_REF: 'master',
        WP_VERCEL_PRODUCTION_ENABLED: 'true',
        WP_PRODUCTION_SUPABASE_REF: 'abcdefghijklmnopqrst',
        DATABASE_URL: 'postgres://pool_user:fake@db.abcdefghijklmnopqrst.supabase.co/postgres',
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_fake',
        CLERK_SECRET_KEY: 'sk_test_fake',
      },
      encoding: 'utf8',
      timeout: 15_000,
    }
  );
  assert.equal(result.status, 1, result.stderr);
  assert.match(
    result.stderr,
    /Vercel application database access requires opt-in Git production on master/
  );
  assert.doesNotMatch(result.stderr, /pool_user:fake/);
});
