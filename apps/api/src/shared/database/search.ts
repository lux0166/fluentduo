// Search is literal contains, not a caller-supplied LIKE expression.
export function containsPattern(query: string | undefined): string | null {
  return query === undefined ? null : `%${query.replace(/[\\%_]/g, '\\$&')}%`;
}
