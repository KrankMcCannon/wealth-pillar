import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedChecks } from './quality.mjs';

const success = Object.fromEntries(
  ['checks', 'build', 'e2e', 'unit', 'integration', 'preview'].map((name) => [
    name,
    { result: 'success' },
  ])
);
test('Quality blocks any failed, cancelled, skipped or missing check', () => {
  assert.deepEqual(failedChecks(success, 'pull_request'), []);
  for (const name of Object.keys(success)) {
    for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
      assert.deepEqual(failedChecks({ ...success, [name]: { result } }, 'pull_request'), [name]);
    }
  }
  assert.equal(failedChecks({}, 'pull_request').length, 6);
  assert.deepEqual(failedChecks({ ...success, preview: { result: 'skipped' } }, 'push'), []);
  assert.deepEqual(failedChecks({ ...success, preview: { result: 'skipped' } }, 'pull_request'), [
    'preview',
  ]);
  assert.deepEqual(failedChecks(success, 'unknown'), ['event']);
});
