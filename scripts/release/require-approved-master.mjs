import { pathToFileURL } from 'node:url';

const SHA = /^[a-f0-9]{40}$/;

const isSha = (value) => typeof value === 'string' && SHA.test(value);

export function selectQualityRun(runs, sha) {
  if (!isSha(sha) || !Array.isArray(runs)) return null;
  const [latest] = runs
    .filter((run) => run.head_sha === sha && run.event === 'push' && run.head_branch === 'master')
    .sort((a, b) => b.run_number - a.run_number);
  return latest?.status === 'completed' && latest.conclusion === 'success' ? latest : null;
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

function githubApi(env) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY ?? '') || !env.GH_TOKEN) {
    throw new Error('GitHub release context is unavailable.');
  }
  const base = 'https://api.github.com/repos/' + env.GITHUB_REPOSITORY;
  return async (path) => {
    const response = await fetch(base + path, {
      headers: {
        authorization: 'Bearer ' + env.GH_TOKEN,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error('GitHub release API returned HTTP ' + response.status + '.');
    return response.json();
  };
}

async function main(env) {
  await assertApprovedMaster(githubApi(env), env.RELEASE_SHA);
  process.stdout.write('Exact protected master commit and its Quality gate verified.\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env).catch((error) => {
    console.error(
      error instanceof Error && error.name === 'Error' ? error.message : 'Release request failed.'
    );
    process.exitCode = 1;
  });
}
