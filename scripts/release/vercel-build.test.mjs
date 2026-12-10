import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildVercel, resolveVercelRelease } from './vercel-build.mjs';
import { RELEASE_CONTRACT, RELEASE_RECEIPT_PATH } from './hosted-build.mjs';

const sha = 'a'.repeat(40);
const env = {
  VERCEL: '1',
  VERCEL_ENV: 'production',
  VERCEL_GIT_PROVIDER: 'github',
  VERCEL_GIT_REPO_OWNER: 'KrankMcCannon',
  VERCEL_GIT_REPO_SLUG: 'wealth-pillar',
  VERCEL_GIT_COMMIT_AUTHOR_LOGIN: 'KrankMcCannon',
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
    { VERCEL_GIT_PROVIDER: undefined },
    { VERCEL_GIT_REPO_OWNER: 'unrelated' },
    { VERCEL_GIT_REPO_SLUG: 'other-repo' },
    { VERCEL_GIT_COMMIT_AUTHOR_LOGIN: 'unlinked-author' },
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
      steps.push([command, ...args]);
      if (command === process.execPath) assert.equal(existsSync(path), false);
      else
        assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {
          sha,
          contract: RELEASE_CONTRACT,
        });
    },
  });
  assert.deepEqual(steps, [
    [process.execPath, '--import', 'tsx', 'scripts/db/verify-deployment.ts'],
    ['corepack', 'pnpm', 'run', 'build'],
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

test('Vercel installs the package.json pnpm pin with a frozen lockfile', () => {
  const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  assert.equal(config.installCommand, 'corepack pnpm install --frozen-lockfile');
});

test('Vercel response rules keep each source and flat key/value headers separate', () => {
  const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  for (const rule of config.headers) {
    assert.equal(typeof rule.source, 'string');
    assert.ok(rule.headers.length > 0);
    for (const header of rule.headers) {
      assert.deepEqual(Object.keys(header).sort(), ['key', 'value']);
      assert.equal(typeof header.key, 'string');
      assert.equal(typeof header.value, 'string');
    }
  }
  assert.ok(
    config.headers
      .find((r) => r.source === '/wealth-pillar-release.json')
      .headers.some((h) => h.key === 'Vercel-CDN-Cache-Control' && h.value === 'no-store')
  );
  assert.ok(
    config.headers
      .find((r) => r.source === '/(.*)')
      .headers.some((h) => h.key === 'Referrer-Policy' && h.value === 'strict-origin')
  );
});
