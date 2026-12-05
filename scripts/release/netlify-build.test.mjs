import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildNetlify,
  PRODUCTION_HOOK,
  RELEASE_CONTRACT,
  RELEASE_RECEIPT_PATH,
  resolveNetlifyRelease,
} from './netlify-build.mjs';

const sha = '1734109befe48691a0b45f0d016a7b9217187db1';
const contract = RELEASE_CONTRACT;
const payload = JSON.stringify({ sha, contract });
const orchestrated = {
  BRANCH: 'master',
  COMMIT_REF: sha,
  CONTEXT: 'production',
  WP_RELEASE_ORCHESTRATED: 'true',
  INCOMING_HOOK_TITLE: PRODUCTION_HOOK,
  INCOMING_HOOK_BODY: payload,
};

function withFixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'wealth-pillar-netlify-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const path = join(cwd, RELEASE_RECEIPT_PATH);
  mkdirSync(join(cwd, 'public'));
  return { cwd, path };
}

test('orchestration is production-only, explicit and fail closed', () => {
  assert.deepEqual(resolveNetlifyRelease(orchestrated), { sha, contract });
  assert.equal(resolveNetlifyRelease({ ...orchestrated, CONTEXT: 'deploy-preview' }), null);
  const rejections = [
    { BRANCH: 'other' },
    { COMMIT_REF: sha.toUpperCase() },
    { COMMIT_REF: 'a'.repeat(40) }, // Git HEAD moved between trigger and checkout.
    { INCOMING_HOOK_TITLE: undefined },
    { INCOMING_HOOK_TITLE: 'unrelated-hook' },
    { INCOMING_HOOK_BODY: undefined },
    { INCOMING_HOOK_BODY: 'not-JSON' },
    { INCOMING_HOOK_BODY: JSON.stringify({ sha, contract, extra: true }) },
    { INCOMING_HOOK_BODY: JSON.stringify({ sha, contract: 'legacy' }) },
    { INCOMING_HOOK_BODY: JSON.stringify([sha, contract]) },
  ];
  for (const change of rejections) {
    assert.throws(() => resolveNetlifyRelease({ ...orchestrated, ...change }));
  }
});

test('legacy production builds still work without a hook or SHA', () => {
  assert.equal(resolveNetlifyRelease({ CONTEXT: 'production' }), null);
  assert.deepEqual(
    resolveNetlifyRelease({
      CONTEXT: 'production',
      COMMIT_REF: sha,
      WP_RELEASE_ORCHESTRATED: 'false',
    }),
    { sha, contract }
  );
});

test('stale receipt cleared; successful runtime preflight comes before emitted receipt and build', (t) => {
  const { cwd, path } = withFixture(t);
  writeFileSync(path, 'stale');
  const steps = [];
  buildNetlify({
    cwd,
    env: orchestrated,
    run(command, args, options) {
      assert.equal(options.env, orchestrated);
      assert.equal(options.cwd, cwd);
      steps.push(args);
      if (command === process.execPath) assert.equal(existsSync(path), false);
      else {
        assert.equal(command, 'pnpm');
        assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { sha, contract });
      }
    },
  });
  assert.deepEqual(steps, [
    ['--import', 'tsx', 'scripts/db/verify-deployment.ts'],
    ['run', 'build'],
  ]);
});

test('wrong SHA never reaches preflight; failed runtime check or build leaves no receipt', (t) => {
  const { cwd, path } = withFixture(t);
  writeFileSync(path, 'old');
  assert.throws(
    () =>
      buildNetlify({
        cwd,
        env: { ...orchestrated, COMMIT_REF: 'a'.repeat(40) },
        run() {
          assert.fail('must not run');
        },
      }),
    /does not authorize/
  );
  assert.equal(existsSync(path), false);
  for (const failingCommand of [process.execPath, 'pnpm']) {
    assert.throws(
      () =>
        buildNetlify({
          cwd,
          env: orchestrated,
          run(command) {
            if (command === failingCommand) throw new Error('simulated failure');
          },
        }),
      /simulated failure/
    );
    assert.equal(existsSync(path), false);
  }
});

test('production Git builds ignored only after explicit activation; previews never build', () => {
  const config = readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8');
  const contexts = config.split(/^\[context\./m).slice(1);
  const production = contexts.find((s) => s.startsWith('production]'));
  const command = production.match(/^\s*ignore = '([^']+)'/m)[1];
  for (const [value, status] of [
    [undefined, 1],
    ['false', 1],
    ['true', 0],
  ]) {
    assert.equal(
      spawnSync('sh', ['-c', command], { env: value ? { WP_RELEASE_ORCHESTRATED: value } : {} })
        .status,
      status
    );
  }
  assert.match(
    contexts.find((s) => s.startsWith('deploy-preview]')),
    /^\s*ignore = "exit 0"$/m
  );
  assert.match(
    contexts.find((s) => s.startsWith('branch-deploy]')),
    /^\s*ignore = "exit 0"$/m
  );
  assert.match(config, /for = "\/wealth-pillar-release\.json"/);
  assert.match(config, /Netlify-CDN-Cache-Control = "no-store"/);
});
