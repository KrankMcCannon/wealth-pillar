import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { assertApprovedMaster, selectQualityRun } from '../release/require-approved-master.mjs';

const sha = 'a'.repeat(40);
const other = 'b'.repeat(40);

const run = {
  head_sha: sha,
  event: 'push',
  head_branch: 'master',
  status: 'completed',
  conclusion: 'success',
  id: 8,
  run_number: 4,
};

test('a PR run, an older success or a pending newer run is not Quality evidence', () => {
  assert.equal(selectQualityRun([run], sha), run);
  assert.equal(selectQualityRun([{ ...run, event: 'pull_request' }], sha), null);
  assert.equal(selectQualityRun([{ ...run, head_branch: 'other' }], sha), null);
  assert.equal(
    selectQualityRun([{ ...run, run_number: 5, status: 'in_progress' }, run], sha),
    null
  );
  assert.equal(
    selectQualityRun([{ ...run, run_number: 5, conclusion: 'failure' }, run], sha),
    null
  );
});

test('manual and automatic paths require exact current master and the actual Quality job', async () => {
  const simulate =
    ({ current = sha, jobs }) =>
    async (path) => {
      if (path === '/git/ref/heads/master') return { object: { sha: current } };
      if (path.startsWith('/actions/workflows/ci.yml/runs?')) return { workflow_runs: [run] };
      if (path.startsWith('/actions/runs/8/jobs?')) return { jobs };
      throw new Error('unexpected path');
    };
  const quality = { name: 'Quality', status: 'completed', conclusion: 'success' };
  await assertApprovedMaster(simulate({ jobs: [quality] }), sha);
  await assert.rejects(
    assertApprovedMaster(simulate({ current: other, jobs: [quality] }), sha),
    /no longer master/
  );
  await assert.rejects(
    assertApprovedMaster(simulate({ jobs: [{ ...quality, conclusion: 'skipped' }] }), sha),
    /required Quality/
  );
  await assert.rejects(assertApprovedMaster(simulate({ jobs: [] }), sha), /required Quality/);
});

test('GitHub migration job remains serialized and gated before applying production SQL', async () => {
  const yaml = await readFile(
    new URL('../../.github/workflows/db-migrate.yml', import.meta.url),
    'utf8'
  );
  assert.match(yaml, /group: wealth-pillar-production-database\n {2}cancel-in-progress: false/);
  assert.match(yaml, /environment: production-db/);
  assert.match(yaml, /require-approved-master\.mjs/);
  assert.ok(
    yaml.indexOf('require-approved-master.mjs') < yaml.indexOf('db:release --production --apply')
  );
  assert.doesNotMatch(yaml, /deployments: write|build.hook|^ {2}publish:/im);
});
