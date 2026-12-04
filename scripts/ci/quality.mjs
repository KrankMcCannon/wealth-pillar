import path from 'node:path';
import { fileURLToPath } from 'node:url';

const required = ['checks', 'unit', 'integration', 'build', 'e2e'];
export function failedChecks(results, event) {
  const failed = required.filter((name) => results?.[name]?.result !== 'success');
  if (!['pull_request', 'push', 'merge_group', 'workflow_dispatch'].includes(event))
    return [...failed, 'event'];
  if (results?.preview?.result !== (event === 'pull_request' ? 'success' : 'skipped')) {
    failed.push('preview');
  }
  return failed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failed = failedChecks(JSON.parse(process.env.RESULTS || '{}'), process.env.CI_EVENT_NAME);
  if (failed.length) process.stderr.write(`Required checks not successful: ${failed.join(', ')}\n`);
  process.exitCode = Number(failed.length > 0);
}
