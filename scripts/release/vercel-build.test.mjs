import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildVercel, resolveVercelRelease } from './vercel-build.mjs';
import { RELEASE_CONTRACT, RELEASE_RECEIPT_PATH } from './netlify-build.mjs';

const sha = 'a'.repeat(40);
const env = {
  VERCEL: '1',
  VERCEL_ENV: 'production',
  VERCEL_GIT_COMMIT_REF: 'master',
  WP_VERCEL_PRODUCTION_ENABLED: 'true',
  VERCEL_GIT_COMMIT_SHA: sha,
};
test('Vercel protection rejects previews, wrong branch and unapproved releases before DB work', () => {
  for (const change of [
    { VERCEL: undefined },
    { VERCEL_ENV: 'preview' },
    { VERCEL_GIT_COMMIT_REF: 'feature' },
    { WP_VERCEL_PRODUCTION_ENABLED: undefined },
    { VERCEL_GIT_COMMIT_SHA: 'not-a-commit' },
  ]) {
    assert.throws(() => resolveVercelRelease({ ...env, ...change }));
  }
});
test('Vercel verifies the database before the receipt and build, and cleans failed receipts', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'wealth-pillar-vercel-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const path = join(cwd, RELEASE_RECEIPT_PATH);
  const steps = [];
  buildVercel({
    env,
    cwd,
    run(command, args) {
      steps.push(args);
      if (command === process.execPath) assert.equal(existsSync(path), false);
      else
        assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {
          sha,
          contract: RELEASE_CONTRACT,
        });
    },
  });
  assert.deepEqual(steps, [
    ['--import', 'tsx', 'scripts/db/verify-deployment.ts'],
    ['run', 'build'],
  ]);
  assert.throws(() =>
    buildVercel({
      env,
      cwd,
      run() {
        throw new Error('preflight failed');
      },
    })
  );
  assert.equal(existsSync(path), false);
});
