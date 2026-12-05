import { pathToFileURL } from 'node:url';
import { buildHostedRelease, RELEASE_CONTRACT } from './netlify-build.mjs';

export function resolveVercelRelease(env) {
  if (
    env.VERCEL !== '1' ||
    env.VERCEL_ENV !== 'production' ||
    env.VERCEL_GIT_COMMIT_REF !== 'master' ||
    env.WP_VERCEL_PRODUCTION_ENABLED !== 'true'
  ) {
    throw new Error('Vercel application releases require opt-in Git production on master.');
  }
  if (
    env.VERCEL_GIT_PROVIDER !== 'github' ||
    env.VERCEL_GIT_REPO_OWNER?.toLowerCase() !== 'krankmccannon' ||
    env.VERCEL_GIT_REPO_SLUG?.toLowerCase() !== 'wealth-pillar' ||
    env.VERCEL_GIT_COMMIT_AUTHOR_LOGIN?.toLowerCase() !== 'krankmccannon'
  ) {
    throw new Error(
      'Release from GitHub KrankMcCannon/wealth-pillar master as KrankMcCannon; do not redeploy uploaded snapshots.'
    );
  }
  const sha = env.VERCEL_GIT_COMMIT_SHA;
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha)) {
    throw new Error('Vercel production needs a valid Git commit SHA.');
  }
  return { sha, contract: RELEASE_CONTRACT };
}
export function buildVercel(options = {}) {
  return buildHostedRelease(resolveVercelRelease, options);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    buildVercel();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Vercel build failed.');
    process.exitCode = 1;
  }
}
