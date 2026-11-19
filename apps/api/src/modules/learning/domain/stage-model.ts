import type { GoalRequirement } from './rubrics';

export interface StageProgress {
  item_id: string;
  status: 'not_started' | 'in_progress' | 'completed';
  reason: string;
  updated_by: string | null;
  updated_at: Date | null;
  version: number;
}
export interface StageRow extends StageProgress {
  sequence_no: number;
  objective: string;
  target_date: string | null;
  goal_requirement?: GoalRequirement | null | undefined;
  qualifying_evidence_count?: number | undefined;
}
