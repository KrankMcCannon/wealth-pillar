import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedChecks } from './quality.mjs';

const success = Object.fromEntries(
  ['checks', 'build', 'unit', 'integration', 'preview'].map((name) => [name, { result: 'success' }])
);
test('Quality blocks any failed, cancelled, skipped or missing check', () => {
  assert.deepEqual(failedChecks(success), []);
  for (const name of Object.keys(success)) {
    for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
      assert.deepEqual(failedChecks({ ...success, [name]: { result } }), [name]);
    }
  }
  assert.equal(failedChecks({}).length, 5);
  assert.deepEqual(failedChecks({ ...success, preview: { result: 'skipped' } }), ['preview']);
});
