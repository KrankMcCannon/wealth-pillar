import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';

const knownStages = new Set(['setup', 'performance', 'cleanup']);

/**
 * Clerk's test helper can log FAPI URLs with temporary auth parameters.
 * Never forward worker console, error messages, call logs, or page snapshots.
 * CI publishes only the numeric benchmark artifact, not Playwright output.
 */
export default class SafePerformanceReporter implements Reporter {
  printsToStdio(): boolean {
    return true;
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const project = test.parent.project()?.name;
    const stage = project && knownStages.has(project) ? project : 'unknown';
    process.stdout.write(`Browser baseline ${stage}: ${result.status}.\n`);
  }

  onError() {
    process.stderr.write('Browser baseline runner error. Check the isolated fixture and runner.\n');
  }

  onEnd(result: FullResult) {
    process.stdout.write(`Browser baseline: ${result.status} (${result.duration} ms).\n`);
  }
}
