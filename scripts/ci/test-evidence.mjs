import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function testEvidence(kind, report) {
  if (kind === 'vitest') {
    const { numTotalTests, numPassedTests, numFailedTests, numPendingTests, numTodoTests } = report;
    if (
      report.success !== true ||
      !Number.isSafeInteger(numTotalTests) ||
      numTotalTests <= 0 ||
      numPassedTests !== numTotalTests ||
      numFailedTests !== 0 ||
      numPendingTests !== 0 ||
      numTodoTests !== 0
    )
      throw new Error(
        'Vitest evidence requires nonempty execution, with no failed or skipped cases'
      );
    return numPassedTests;
  }
  if (kind === 'smoke') {
    const { expected, unexpected, flaky, skipped } = report.stats ?? {};
    // 6 application cases + real Clerk setup and DB cleanup.
    if (
      !Number.isSafeInteger(expected) ||
      expected < 8 ||
      unexpected !== 0 ||
      flaky !== 0 ||
      skipped !== 0
    )
      throw new Error(
        'Smoke evidence requires at least eight executed cases and no skipped or flaky tests'
      );
    return expected;
  }
  throw new Error('Unknown evidence format');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , kind, path] = process.argv;
  const count = testEvidence(kind, JSON.parse(readFileSync(path, 'utf8')));
  const line = `Verified ${kind}: ${count} executed and passed.\n`;
  process.stdout.write(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line);
}
