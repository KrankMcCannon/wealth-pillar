import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testEvidence } from './test-evidence.mjs';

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
  const passing = { expected: 8, unexpected: 0, flaky: 0, skipped: 0 };
  assert.equal(testEvidence('smoke', { stats: passing }), 8);
  for (const override of [
    { expected: 2 },
    { expected: 7 },
    { flaky: 1 },
    { skipped: 1 },
    { unexpected: undefined },
  ]) {
    assert.throws(() => testEvidence('smoke', { stats: { ...passing, ...override } }));
  }
});
