import path from 'node:path';
import { fileURLToPath } from 'node:url';

const required = ['checks', 'unit', 'integration', 'build', 'preview'];

export function failedChecks(results) {
  return required.filter((name) => results?.[name]?.result !== 'success');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failed = failedChecks(JSON.parse(process.env.RESULTS || '{}'));
  if (failed.length) process.stderr.write(`Required checks not successful: ${failed.join(', ')}\n`);
  process.exitCode = Number(failed.length > 0);
}
