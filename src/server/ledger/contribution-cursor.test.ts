import { afterEach, expect, it, vi } from 'vitest';
import { readContributionCursor, writeContributionCursor } from './contribution-cursor';

const row = {
  date: '2026-11-18',
  created_at: '2026-11-18 00:01:02.000003+00',
  id: '00000000-0000-0000-0000-000000000022',
};
const scope = ['reserve', 'synthetic-group', 'synthetic-viewer'];

afterEach(() => vi.unstubAllEnvs());

it('round trips the exact cursor without exposing row ID or timestamp in the URL', () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_explicitly_synthetic_cursor_fixture');
  const first = writeContributionCursor(row, scope);
  expect(first).not.toEqual(writeContributionCursor(row, scope));
  expect(Buffer.from(first, 'base64url').includes(row.id)).toBe(false);
  expect(readContributionCursor(first, scope)).toEqual({
    date: row.date,
    createdAt: row.created_at,
    id: row.id,
  });
});

it('rejects a tampered cursor or a different viewer, group or metric', () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_explicitly_synthetic_cursor_fixture');
  const token = writeContributionCursor(row, scope);
  const tampered = token.slice(0, 30) + (token[30] === 'A' ? 'B' : 'A') + token.slice(31);
  expect(readContributionCursor(tampered, scope)).toBeUndefined();
  expect(readContributionCursor(token, ['budget', ...scope.slice(1)])).toBeUndefined();
  expect(readContributionCursor(token, [scope[0]!, 'other-group', scope[2]!])).toBeUndefined();
  expect(readContributionCursor(token, [...scope.slice(0, 2), 'other-user'])).toBeUndefined();
});
