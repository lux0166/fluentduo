import { createHash } from 'node:crypto';
import type { RagArm } from './contracts';

export interface RagRunKeyInput {
  scope_id: string;
  attempt_id: string;
  enrollment_id: string;
  input_revision: number;
  consent_version: number;
  comparison_key: string;
  rubric_version: string;
  snapshot_hash: string;
  prompt_version: string;
  arm: RagArm;
  models: readonly [string, string];
  repeat_index?: number;
}

export function computeRagRunKey(input: RagRunKeyInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        input.scope_id,
        input.attempt_id,
        input.enrollment_id,
        input.input_revision,
        input.consent_version,
        input.comparison_key,
        input.rubric_version,
        input.snapshot_hash,
        input.prompt_version,
        input.arm,
        [...input.models],
        input.repeat_index ?? 0,
      ]),
    )
    .digest('hex');
}
