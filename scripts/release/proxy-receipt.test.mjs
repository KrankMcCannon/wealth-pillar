import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

test('only the exact static release receipt bypasses the Next proxy', () => {
  const source = `
globalThis.AsyncLocalStorage = require('node:async_hooks').AsyncLocalStorage;
const { config } = require('./proxy.ts');
const { unstable_doesMiddlewareMatch: match } = require('next/experimental/testing/server');
const paths = ['/wealth-pillar-release.json?cache=abc', '/wealth-pillar-release.jsonx', '/api/ping', '/it/accounts'];
process.stdout.write(JSON.stringify(paths.map((url) => match({ config, url }))));
`;
  const result = execFileSync(process.execPath, ['--import', 'tsx', '-e', source], {
    encoding: 'utf8',
  });
  assert.deepEqual(JSON.parse(result), [false, true, true, true]);
});
