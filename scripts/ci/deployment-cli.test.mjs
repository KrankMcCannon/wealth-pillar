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
        CONTEXT: 'deploy-preview',
        WP_PRODUCTION_SUPABASE_REF: 'abcdefghijklmnopqrst',
        WP_PREVIEW_SUPABASE_REF: 'zyxwvutsrqponmlkjihg',
        DATABASE_URL: 'postgres://pool_user:fake@db.abcdefghijklmnopqrst.supabase.co/postgres',
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_fake',
        CLERK_SECRET_KEY: 'sk_test_fake',
      },
      encoding: 'utf8',
      timeout: 15_000,
    }
  );
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /DATABASE_URL does not match the approved database/);
  assert.doesNotMatch(result.stderr, /pool_user:fake/);
});
