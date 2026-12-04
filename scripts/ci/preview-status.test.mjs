import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewStatus } from './preview-status.mjs';
test('accepts only the Wealth Pillar preview status and URL for the actual PR', () => {
  const correct = {
    context: 'netlify/wealthpillar/deploy-preview',
    state: 'success',
    creator: { id: 40209326 },
    target_url: 'https://deploy-preview-106--wealthpillar.netlify.app',
  };
  assert.equal(previewStatus([correct], '106'), 'ready');
  assert.equal(previewStatus([correct], '107'), 'failed');
  assert.equal(previewStatus([{ ...correct, creator: { id: 1 } }], '106'), 'failed');
  assert.equal(previewStatus([{ ...correct, context: 'other' }], '106'), 'pending');
  assert.equal(previewStatus([{ ...correct, state: 'pending' }], '106'), 'pending');
  assert.equal(previewStatus([{ ...correct, state: 'failure' }], '106'), 'failed');
  assert.equal(
    previewStatus([{ ...correct, target_url: 'https://evil.invalid' }], '106'),
    'failed'
  );
});
