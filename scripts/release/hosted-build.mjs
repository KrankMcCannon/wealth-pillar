import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const RELEASE_CONTRACT = 'wealth-pillar-release-v1';
export const RELEASE_RECEIPT_PATH = 'public/wealth-pillar-release.json';

function runBuildStep(command, args, options) {
  const result = spawnSync(command, args, { ...options, stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    throw new Error(
      `${command === process.execPath ? 'Database preflight' : 'Next.js build'} failed.`
    );
  }
}

/** Receipt is included in Next's public files only after the actual runtime DB check. */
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
    run('corepack', ['pnpm', 'run', 'build'], { cwd, env });
  } catch (error) {
    rmSync(path, { force: true });
    throw error;
  } finally {
    rmSync(temporary, { force: true });
  }
}
