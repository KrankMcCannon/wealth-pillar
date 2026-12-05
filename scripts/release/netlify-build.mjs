import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RELEASE_CONTRACT = 'wealth-pillar-release-v1';
export const PRODUCTION_HOOK = 'wealth-pillar-production';
export const RELEASE_RECEIPT_PATH = 'public/wealth-pillar-release.json';
const COMMIT_SHA = /^[a-f0-9]{40}$/;

/** Prevent a branch-HEAD build from publishing after it diverges from the verified release SHA. */
export function resolveNetlifyRelease(env) {
  const sha =
    typeof env.COMMIT_REF === 'string' && COMMIT_SHA.test(env.COMMIT_REF) ? env.COMMIT_REF : null;
  if (env.CONTEXT !== 'production') return null;

  if (env.WP_RELEASE_ORCHESTRATED === 'true') {
    if (env.BRANCH !== 'master' || !sha) {
      throw new Error('Production release requires the master branch and a valid commit SHA.');
    }
    if (env.INCOMING_HOOK_TITLE !== PRODUCTION_HOOK) {
      throw new Error('Orchestrated production releases require the dedicated build hook.');
    }

    let payload;
    try {
      if (typeof env.INCOMING_HOOK_BODY !== 'string' || env.INCOMING_HOOK_BODY.length > 512) {
        throw new Error('Invalid body');
      }
      payload = JSON.parse(env.INCOMING_HOOK_BODY);
    } catch {
      throw new Error('Orchestrated production releases require a valid build-hook payload.');
    }
    if (
      !payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload) ||
      Object.keys(payload).length !== 2 ||
      payload.contract !== RELEASE_CONTRACT ||
      payload.sha !== sha
    ) {
      throw new Error('Build-hook payload does not authorize the checked out commit SHA.');
    }
  }

  return sha ? { sha, contract: RELEASE_CONTRACT } : null;
}

function runBuildStep(command, args, options) {
  const result = spawnSync(command, args, { ...options, stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    throw new Error(
      `${command === process.execPath ? 'Database preflight' : 'Next.js build'} failed.`
    );
  }
}

/** Receipt is included in Next's public files only after the actual runtime DB check. */
export function buildNetlify(options = {}) {
  return buildHostedRelease(resolveNetlifyRelease, options);
}
export function buildHostedRelease(
  resolveRelease,
  { env = process.env, cwd = process.cwd(), run = runBuildStep } = {}
) {
  const path = join(cwd, RELEASE_RECEIPT_PATH);
  const temporary = `${path}.${randomUUID()}.tmp`;
  rmSync(path, { force: true });
  try {
    const receipt = resolveRelease(env);
    run(process.execPath, ['--import', 'tsx', 'scripts/db/verify-deployment.ts'], { cwd, env });
    if (receipt) {
      mkdirSync(join(cwd, 'public'), { recursive: true });
      writeFileSync(temporary, `${JSON.stringify(receipt)}\n`, { flag: 'wx' });
      renameSync(temporary, path);
    }
    run('pnpm', ['run', 'build'], { cwd, env });
  } catch (error) {
    rmSync(path, { force: true });
    throw error;
  } finally {
    rmSync(temporary, { force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    buildNetlify();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Netlify build failed.');
    process.exitCode = 1;
  }
}
