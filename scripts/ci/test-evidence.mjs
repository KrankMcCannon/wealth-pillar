import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { smokeCases } from './smoke-cases.mjs';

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
    if (
      !Number.isSafeInteger(expected) ||
      expected < smokeCases.length + 2 ||
      unexpected !== 0 ||
      flaky !== 0 ||
      skipped !== 0
    )
      throw new Error(
        'Smoke evidence requires every core case, setup and cleanup, without skips or flakes'
      );

    const passed = new Set();
    function visit(suite) {
      for (const spec of suite.specs ?? []) {
        for (const test of spec.tests ?? []) {
          if (
            test.status === 'expected' &&
            test.expectedStatus === 'passed' &&
            test.results?.length === 1 &&
            test.results[0].status === 'passed'
          )
            passed.add(JSON.stringify([test.projectName, spec.file, spec.title]));
        }
      }
      for (const child of suite.suites ?? []) visit(child);
    }
    for (const suite of report.suites ?? []) visit(suite);

    for (const [file, title] of smokeCases) {
      if (!passed.has(JSON.stringify(['smoke', file, title])))
        throw new Error(`Missing passing smoke case: ${file} > ${title}`);
    }
    for (const [project, file] of [
      ['setup', 'global.setup.ts'],
      ['cleanup', 'global.teardown.ts'],
    ]) {
      if (
        ![...passed].some((key) => {
          const [name, path] = JSON.parse(key);
          return name === project && path === file;
        })
      )
        throw new Error(`Missing passing smoke ${project} project`);
    }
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
