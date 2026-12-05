import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  CONTRACT,
  acceptsPublishedReceipt,
  assertApprovedMaster,
  assertEarlierPublicationSettled,
  explicitRetryRequested,
  coordinate,
  requireHook,
  selectQualityRun,
} from '../release/coordinate.mjs';

const sha = 'a'.repeat(40);
const other = 'b'.repeat(40);
const proof = { sha, contract: CONTRACT };

test('only the exact production receipt is a publication proof', () => {
  assert.equal(acceptsPublishedReceipt(proof, sha), true);
  assert.equal(acceptsPublishedReceipt({ ...proof, sha: other }, sha), false);
  assert.equal(acceptsPublishedReceipt({ ...proof, extra: true }, sha), false);
  assert.equal(acceptsPublishedReceipt({ sha }, sha), false);
  assert.equal(acceptsPublishedReceipt(null, sha), false);
});

test('rejects credentials, redirects encoded as params and non-Netlify endpoints', () => {
  const valid = 'https://api.netlify.com/build_hooks/' + 'a'.repeat(24);
  assert.equal(requireHook(valid), valid);
  for (const bad of [
    valid + '?branch=preview',
    valid.replace('https://', 'http://'),
    valid.replace('api.netlify.com', 'lookalike.example'),
    valid.replace('api.netlify.com', 'me:secret@api.netlify.com'),
    '',
  ]) {
    assert.throws(() => requireHook(bad), /WP_NETLIFY_BUILD_HOOK/);
  }
});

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

function fixture(overrides = {}) {
  const events = [];
  const deps = {
    sha,
    attempts: 2,
    assertMaster: async () => {
      events.push('master');
    },
    readProof: async () => null,
    lookup: async () => null,
    claim: async () => {
      events.push('claim');
      return { id: 1 };
    },
    markPending: async (id) => {
      events.push('pending:' + id);
    },
    finish: async (id) => {
      events.push('finish:' + id);
    },
    trigger: async (body) => {
      assert.deepEqual(body, proof);
      events.push('post');
    },
    pause: async () => {
      events.push('wait');
    },
    ...overrides,
  };
  return { deps, events };
}

test('migration is a workflow dependency and the public receipt is required after dispatch', async () => {
  const yaml = await readFile(
    new URL('../../.github/workflows/db-migrate.yml', import.meta.url),
    'utf8'
  );
  assert.match(yaml, /publish:\n\s+needs: migrate/);
  assert.match(yaml, /needs\.migrate\.result == 'success'/);
  assert.ok(yaml.indexOf('coordinate.mjs check') < yaml.indexOf('db:release --production --apply'));
  let consumption = 0;
  const { deps, events } = fixture({
    readProof: async () => (++consumption >= 4 ? proof : { ...proof, sha: other }),
  });
  assert.equal(await coordinate(deps), 'published');
  assert.deepEqual(events, ['master', 'claim', 'pending:1', 'master', 'post', 'wait', 'finish:1']);
});

test('does not request a new build when the exact commit is already public', async () => {
  const { deps, events } = fixture({
    readProof: async () => proof,
    lookup: async () => ({ id: 8 }),
  });
  assert.equal(await coordinate(deps), 'already-published');
  assert.deepEqual(events, ['master', 'finish:8']);
});

test('a failed or uncertain earlier POST is not duplicated on rerun', async () => {
  let posts = 0;
  let record;
  const { deps } = fixture({
    lookup: async () => record,
    claim: async () => (record = { id: 9 }),
    trigger: async () => {
      posts++;
      throw new Error('uncertain');
    },
  });
  await assert.rejects(coordinate(deps), /uncertain/);
  await assert.rejects(coordinate(deps), /no automatic duplicate/);
  assert.equal(posts, 1);
});

test('an existing request can reach published state without sending a second hook', async () => {
  let reads = 0;
  const { deps, events } = fixture({
    lookup: async () => ({ id: 4 }),
    readProof: async () => (++reads === 3 ? proof : null),
  });
  assert.equal(await coordinate(deps), 'confirmed-existing');
  assert.ok(!events.includes('post'));
  assert.ok(events.includes('finish:4'));
});

test('attempting to deploy a superseded commit does not trigger a hook', async () => {
  let reads = 0;
  const cancelled = [];
  const { deps, events } = fixture({
    cancelUndispatched: async (id) => cancelled.push(id),
    assertMaster: async () => {
      if (++reads === 2) throw new Error('superseded');
    },
  });
  await assert.rejects(coordinate(deps), /superseded/);
  assert.ok(!events.includes('post'));
  assert.deepEqual(cancelled, [1]);
});

test('an explicit retry can dispatch once, but only after proof and master rechecks', async () => {
  let reads = 0;
  const { deps, events } = fixture({
    allowRetry: true,
    lookup: async () => ({ id: 4 }),
    readProof: async () => (++reads >= 3 ? proof : null),
  });
  assert.equal(await coordinate(deps), 'published');
  assert.deepEqual(events, ['master', 'claim', 'pending:1', 'master', 'post', 'finish:1']);
});

test('a later SHA waits for the earlier deployment claim, even after the earlier run timed out', async () => {
  const previous = {
    sha,
    lookupEarlier: async () => ({ id: 8, sha: other }),
    readStatus: async () => 'in_progress',
    readProof: async () => null,
    finish: async () => {
      throw new Error('not actually public');
    },
    retire: async () => {
      throw new Error('not authorized');
    },
  };
  const { deps, events } = fixture({
    requireEarlierSettled: () => assertEarlierPublicationSettled(previous),
  });
  await assert.rejects(coordinate(deps), /previous master build is unconfirmed/);
  assert.deepEqual(events, ['master']);
  const finished = [];
  await assertEarlierPublicationSettled({
    ...previous,
    readProof: async () => ({ ...proof, sha: other }),
    finish: async (id) => finished.push(id),
  });
  assert.deepEqual(finished, [8]);
});

test('GitHub reruns cannot reuse a manual request authorizing a second POST', () => {
  const env = {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_RUN_ATTEMPT: '1',
    WP_RETRY_NETLIFY: 'true',
  };
  assert.equal(explicitRetryRequested(env), true);
  assert.equal(explicitRetryRequested({ ...env, GITHUB_RUN_ATTEMPT: '2' }), false);
  assert.equal(explicitRetryRequested({ ...env, GITHUB_EVENT_NAME: 'workflow_run' }), false);
});
