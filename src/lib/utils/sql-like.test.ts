import { expect, it } from 'vitest';
import { literalContainsPattern } from './sql-like';

it('escapes PostgreSQL wildcards and escape characters for literal searches', () => {
  expect(literalContainsPattern('50%_a\\b')).toBe('%50\\%\\_a\\\\b%');
  expect(literalContainsPattern('caffè')).toBe('%caffè%');
});
