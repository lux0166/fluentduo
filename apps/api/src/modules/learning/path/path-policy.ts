import { createHash } from 'node:crypto';
import { canonicalJson } from '../../../shared/idempotency/idempotency';
import type { Observation } from './path.repository';
export const LEARNING_POLICY = 'learning-v1';
export function fingerprint(input: unknown) {
  return createHash('sha256').update(canonicalJson(input)).digest('hex');
}
export function readyObservations(rows: readonly Observation[]) {
  const valid = rows.filter((o) => o.valid);
  return (
    valid.length >= 2 &&
    valid.slice(0, 2).every((o) => o.outcome === 'independent') &&
    new Set(valid.slice(0, 2).map((o) => o.source_kind + o.source_id)).size === 2
  );
}
