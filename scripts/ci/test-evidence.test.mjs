import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testEvidence } from './test-evidence.mjs';
import { smokeCases } from './smoke-cases.mjs';

test('Vitest cannot pass with no tests, suppressed skips or missing counters', () => {
  const passing = {
    success: true,
    numTotalTests: 10,
    numPassedTests: 10,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
  };
  assert.equal(testEvidence('vitest', passing), 10);
  for (const override of [
    { numTotalTests: 0, numPassedTests: 0 },
    { numPassedTests: 9, numPendingTests: 1 },
    { numTodoTests: 1 },
    { success: false },
    { numFailedTests: undefined },
  ]) {
    assert.throws(() => testEvidence('vitest', { ...passing, ...override }));
  }
});

test('smoke cannot pass with only setup/teardown, skipped, missing or flaky cases', () => {
  const passing = { expected: smokeCases.length + 2, unexpected: 0, flaky: 0, skipped: 0 };
  const entry = (projectName, file, title) => ({
    file,
    title,
    tests: [
      {
        projectName,
        expectedStatus: 'passed',
        status: 'expected',
        results: [{ status: 'passed' }],
      },
    ],
  });
  const specs = [
    ...smokeCases.map(([file, title]) => entry('smoke', file, title)),
    entry('setup', 'global.setup.ts', 'Set up'),
    entry('cleanup', 'global.teardown.ts', 'Clean up'),
  ];
  const suites = [{ suites: [{ specs }] }];
  assert.equal(testEvidence('smoke', { stats: passing, suites }), passing.expected);
  for (const override of [
    { expected: 2 },
    { expected: passing.expected - 1 },
    { flaky: 1 },
    { skipped: 1 },
    { unexpected: undefined },
  ]) {
    assert.throws(() => testEvidence('smoke', { stats: { ...passing, ...override }, suites }));
  }
  assert.equal(
    testEvidence('smoke', { stats: passing, suites: [{ specs: [...specs].reverse() }] }),
    passing.expected
  );
  for (const [file, title] of smokeCases) {
    const remaining = specs.filter((spec) => spec.file !== file || spec.title !== title);
    assert.throws(() => testEvidence('smoke', { stats: passing, suites: [{ specs: remaining }] }), {
      message: `Missing passing smoke case: ${file} > ${title}`,
    });
  }
  assert.throws(
    () => testEvidence('smoke', { stats: passing, suites: [{ specs: specs.slice(0, -1) }] }),
    /Missing passing smoke cleanup project/
  );
});
