/** Escape PostgreSQL LIKE metacharacters for a literal substring search. */
export function literalContainsPattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, '\\$&')}%`;
}
