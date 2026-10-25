import { learningHistoryMetadata } from './learning-history.contract';

export function learningMetadata(input: unknown) {
  const source: Record<string, unknown> =
    typeof input === 'object' && input !== null && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const safe: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(learningHistoryMetadata.shape)) {
    const result = schema.safeParse(source[key]);
    if (result.success && result.data !== undefined) safe[key] = result.data;
  }
  return learningHistoryMetadata.parse(safe);
}
