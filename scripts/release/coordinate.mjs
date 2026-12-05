import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

export const CONTRACT = 'wealth-pillar-release-v1';
const SHA = /^[a-f0-9]{40}$/;
const SITE = 'https://wealthpillar.netlify.app';
const PROOF = SITE + '/wealth-pillar-release.json';
const ENVIRONMENT = 'netlify-production';
const TASK = 'deploy:wealth-pillar';

export const isSha = (value) => typeof value === 'string' && SHA.test(value);

export function selectQualityRun(runs, sha) {
  if (!isSha(sha) || !Array.isArray(runs)) return null;
  const [latest] = runs
    .filter((run) => run.head_sha === sha && run.event === 'push' && run.head_branch === 'master')
    .sort((a, b) => b.run_number - a.run_number);
  return latest?.status === 'completed' && latest.conclusion === 'success' ? latest : null;
}

export function acceptsPublishedReceipt(receipt, sha) {
  return (
    isSha(sha) &&
    receipt?.contract === CONTRACT &&
    receipt.sha === sha &&
    Object.keys(receipt).length === 2
  );
}

export function requireHook(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Configure WP_NETLIFY_BUILD_HOOK in the protected GitHub environment.');
  }
  if (
    url.origin !== 'https://api.netlify.com' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/build_hooks\/[a-zA-Z0-9_-]{16,96}$/.test(url.pathname)
  ) {
    throw new Error('WP_NETLIFY_BUILD_HOOK is not a Netlify build-hook URL.');
  }
  return url.href;
}

export async function assertApprovedMaster(api, sha) {
  await assertCurrentMaster(api, sha);
  const runs = await api(
    '/actions/workflows/ci.yml/runs?' +
      new URLSearchParams({
        head_sha: sha,
        event: 'push',
        per_page: '10',
      })
  );
  const run = selectQualityRun(runs?.workflow_runs, sha);
  if (!Number.isSafeInteger(run?.id)) {
    throw new Error('Release blocked: no successful CI push run on this exact master commit.');
  }
  const currentAttempt = await api('/actions/runs/' + run.id + '/jobs?filter=latest&per_page=100');
  const quality = currentAttempt?.jobs?.filter((job) => job.name === 'Quality') ?? [];
  if (
    quality.length !== 1 ||
    quality[0].status !== 'completed' ||
    quality[0].conclusion !== 'success'
  ) {
    throw new Error('Release blocked: required Quality job did not pass on this commit.');
  }
}

async function assertCurrentMaster(api, sha) {
  if (!isSha(sha)) throw new Error('Invalid release commit.');
  const ref = await api('/git/ref/heads/master');
  if (ref?.object?.sha !== sha) throw new Error('Release commit is no longer master.');
}

export function explicitRetryRequested(env) {
  return (
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_RUN_ATTEMPT === '1' &&
    env.WP_RETRY_NETLIFY === 'true'
  );
}

export async function assertEarlierPublicationSettled({
  sha,
  lookupEarlier,
  readStatus,
  readProof,
  finish,
  retire,
  allowRetry,
}) {
  const earlier = await lookupEarlier();
  if (!earlier || earlier.sha === sha) return;
  if (!isSha(earlier.sha) || !Number.isSafeInteger(earlier.id)) {
    throw new Error('Invalid earlier production claim.');
  }
  if (['success', 'failure', 'error', 'inactive'].includes(await readStatus(earlier.id))) return;
  if (acceptsPublishedReceipt(await readProof(), earlier.sha)) {
    await finish(earlier.id);
    return;
  }
  if (allowRetry) {
    await retire(earlier.id);
    return;
  }
  throw new Error(
    'A previous master build is unconfirmed. Verify it is not active in Netlify before requesting an explicit retry.'
  );
}

export async function coordinate({
  sha,
  allowRetry = false,
  assertMaster,
  readProof,
  lookup,
  requireEarlierSettled = async () => {},
  cancelUndispatched = async () => {},
  claim,
  markPending,
  finish,
  trigger,
  pause,
  attempts = 30,
}) {
  await assertMaster();
  const existing = await lookup();
  if (acceptsPublishedReceipt(await readProof(), sha)) {
    if (existing) await finish(existing.id);
    return 'already-published';
  }

  let record = existing;
  let dispatched = false;
  if (!record || allowRetry) {
    await requireEarlierSettled();
    // Persist the claim before POST. If interrupted after claiming or if POST
    // returns an ambiguous error, a routine rerun observes but does not POST.
    record = await claim();
    try {
      await markPending(record.id);
      await assertMaster();
    } catch (error) {
      // No request was sent yet, so the successor need not wait.
      await cancelUndispatched(record.id);
      throw error;
    }
    if (acceptsPublishedReceipt(await readProof(), sha)) {
      await finish(record.id);
      return 'already-published';
    }
    await trigger({ sha, contract: CONTRACT });
    dispatched = true;
  }
  // After dispatch, a subsequent Git push is not a reason to interrupt the
  // current verification or allow concurrent Netlify publications.
  for (let i = 0; i < attempts; i++) {
    if (acceptsPublishedReceipt(await readProof(), sha)) {
      await finish(record.id);
      return dispatched ? 'published' : 'confirmed-existing';
    }
    if (i < attempts - 1) await pause();
  }
  throw new Error(
    'Netlify publication unconfirmed. Verify the deploy in Netlify before requesting an explicit retry; no automatic duplicate was sent.'
  );
}

function githubApi(env) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY ?? '') || !env.GH_TOKEN) {
    throw new Error('GitHub release context is unavailable.');
  }
  const base = 'https://api.github.com/repos/' + env.GITHUB_REPOSITORY;
  return async (path, body) => {
    const response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: 'Bearer ' + env.GH_TOKEN,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error('GitHub release API returned HTTP ' + response.status + '.');
    return response.json();
  };
}

async function readPublishedProof(sha) {
  try {
    const url = new URL(PROOF);
    url.searchParams.set('release_check', sha + '-' + Date.now());
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
      cache: 'no-store',
      headers: { accept: 'application/json', 'cache-control': 'no-cache' },
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
      return null;
    }
    return await response.json();
  } catch {
    // A missing/unreachable public receipt is not evidence that no build exists.
    return null;
  }
}

async function main(mode, env) {
  const sha = env.RELEASE_SHA;
  if (!isSha(sha)) throw new Error('Invalid release commit.');
  const api = githubApi(env);
  if (mode === 'check') {
    await assertApprovedMaster(api, sha);
    process.stdout.write('Exact protected master commit and its Quality gate verified.\n');
    return;
  }
  if (mode !== 'deploy') throw new Error('Expected check or deploy.');
  const hook = requireHook(env.WP_NETLIFY_BUILD_HOOK);
  const logUrl =
    'https://github.com/' + env.GITHUB_REPOSITORY + '/actions/runs/' + env.GITHUB_RUN_ID;
  if (!/^\d+$/.test(env.GITHUB_RUN_ID ?? '')) throw new Error('Invalid GitHub run ID.');
  const allowRetry = explicitRetryRequested(env);
  const recent = new URLSearchParams({ environment: ENVIRONMENT, task: TASK, per_page: '30' });
  const exact = new URLSearchParams({ ...Object.fromEntries(recent), sha });
  async function claims(query) {
    const records = await api('/deployments?' + query);
    if (!Array.isArray(records)) throw new Error('Could not verify previous deployment claims.');
    return records
      .filter(
        (item) =>
          item.environment === ENVIRONMENT && item.task === TASK && Number.isSafeInteger(item.id)
      )
      .sort((a, b) => b.id - a.id);
  }
  const addStatus = (id, body) =>
    api('/deployments/' + id + '/statuses', { ...body, log_url: logUrl });
  const finish = (id) =>
    addStatus(id, {
      state: 'success',
      description: 'Exact commit verified on Netlify production',
      environment_url: SITE,
    });
  const readProof = () => readPublishedProof(sha);
  async function readStatus(id) {
    const statuses = await api('/deployments/' + id + '/statuses?per_page=1');
    if (!Array.isArray(statuses)) throw new Error('Could not verify deployment status.');
    return statuses[0]?.state;
  }
  const result = await coordinate({
    sha,
    allowRetry,
    assertMaster: () => assertCurrentMaster(api, sha),
    readProof,
    async lookup() {
      const record = (await claims(exact)).find((item) => item.sha === sha);
      if (record && (await readStatus(record.id)) !== 'inactive') return record;
      return undefined;
    },
    requireEarlierSettled: () =>
      assertEarlierPublicationSettled({
        sha,
        allowRetry,
        readProof,
        finish,
        async lookupEarlier() {
          return (await claims(recent))[0];
        },
        readStatus,
        retire: (id) =>
          addStatus(id, {
            state: 'inactive',
            description: 'Operator confirmed the earlier deploy is no longer active',
          }),
      }),
    async claim() {
      const record = await api('/deployments', {
        ref: sha,
        task: TASK,
        auto_merge: false,
        required_contexts: [],
        environment: ENVIRONMENT,
        production_environment: true,
        description: 'Netlify production release after verified migration',
      });
      if (!Number.isSafeInteger(record?.id) || record.sha !== sha) {
        throw new Error('Could not verify GitHub deployment claim; no hook requested.');
      }
      return record;
    },
    cancelUndispatched: (id) =>
      addStatus(id, {
        state: 'inactive',
        description: 'Release stopped before requesting a Netlify build',
      }),
    markPending: (id) =>
      addStatus(id, {
        state: 'in_progress',
        description: 'Waiting for Netlify production publication',
      }),
    finish,
    async trigger(body) {
      let response;
      try {
        response = await fetch(hook, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
        });
      } catch {
        throw new Error('Netlify hook outcome unknown. Check Netlify before explicitly retrying.');
      }
      if (!response.ok) {
        throw new Error(
          'Netlify hook returned HTTP ' + response.status + '. Check Netlify before retrying.'
        );
      }
      process.stdout.write('Netlify build queued; waiting for the published receipt.\n');
    },
    pause: () => sleep(10_000),
  });
  process.stdout.write(JSON.stringify({ result, sha }) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2], process.env).catch((error) => {
    console.error(
      error instanceof Error && error.name === 'Error' ? error.message : 'Release request failed.'
    );
    process.exitCode = 1;
  });
}
