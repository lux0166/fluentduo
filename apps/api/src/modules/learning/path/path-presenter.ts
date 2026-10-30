import type { Recommendation } from './path.repository';

export function publicRecommendation(row: Recommendation) {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    criterion_id: row.criterion_id,
    content_id: row.content_id,
    reason_code: row.reason_code,
    evidence_snapshot: row.evidence_snapshot,
    proposed_items: row.proposed_items,
    version: row.version,
    assignment_id: row.assignment_id,
    draft_plan_id: row.draft_plan_id,
    created_at: row.created_at,
  };
}
