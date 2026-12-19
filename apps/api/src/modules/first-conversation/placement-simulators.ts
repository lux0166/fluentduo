import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  buildAiEvaluationFromGradingV2,
  buildFixtureAiGradingV2,
  type AiObjectiveScoringSummary,
} from './ai-assessment.policy';
import type { AiExamSnapshotV2, AiEvaluationResult } from './ai-assessment.types';

export type Slot = 'A' | 'B';
export const rubricVersion = 'fixture-office-reading-v1';
export const readingCondition = 'objective_quiz:reading';
export interface WritingInput {
  form_snapshot: AiExamSnapshotV2;
  objective_result: AiObjectiveScoringSummary;
  writing_drafts: { task1: string; task2: string };
  elapsed_seconds: number;
}

export function readingEvidence(objective: AiObjectiveScoringSummary) {
  return {
    skill: 'reading' as const,
    rubric: rubricVersion,
    fields: objective.item_results
      .filter((item) => item.section === 'reading_single' || item.section === 'reading_double')
      .map((item) => ({
        id: item.id,
        answered: item.user_answer_text !== null,
        correct: item.is_correct,
        section: item.section,
      })),
  };
}
export type ReadingEvidence = ReturnType<typeof readingEvidence>;
export const ratingSchema = z.strictObject({
  model_version: z.string(),
  skill: z.literal('reading'),
  prediction: z.enum(['pass', 'fail', 'insufficient']),
  priority: z.literal('reading').nullable(),
  evidence_ids: z.array(z.string()).min(1).max(12),
  next_task_id: z.literal('verify-office-reading'),
  reason_vi: z.string().trim().min(5).max(400),
});

// These two deliberately different test doubles exercise disagreement, abstention
// and isolation. Their thresholds are not calibrated estimates of learner ability.
@Injectable()
export class PlacementSimulators {
  identity(slot: Slot) {
    return slot === 'A' ? 'fixture:reading-total-v1' : 'fixture:reading-sections-v1';
  }

  async rate(slot: Slot, input: ReadingEvidence): Promise<z.infer<typeof ratingSchema>> {
    const answered = input.fields.filter((x) => x.answered);
    const correct = answered.filter((x) => x.correct);
    const insufficient = answered.length !== input.fields.length;
    const passes =
      slot === 'A'
        ? correct.length >= 9
        : correct.filter((x) => x.section === 'reading_single').length >= 6 &&
          correct.filter((x) => x.section === 'reading_double').length >= 3;
    return {
      model_version: this.identity(slot),
      skill: 'reading',
      evidence_ids: input.fields.map((x) => x.id),
      prediction: insufficient ? 'insufficient' : passes ? 'pass' : 'fail',
      priority: insufficient || passes ? null : 'reading',
      next_task_id: 'verify-office-reading',
      reason_vi: insufficient
        ? 'Chưa đủ câu trả lời để dự đoán.'
        : slot === 'A'
          ? `Mô phỏng theo tổng số câu Đọc đúng, đạt ${correct.length}/${input.fields.length}.`
          : `Mô phỏng theo từng phần, đúng ${correct.filter((x) => x.section === 'reading_single').length}/8 câu đơn và ${correct.filter((x) => x.section === 'reading_double').length}/4 câu ghép.`,
    };
  }

  async grade(input: WritingInput): Promise<AiEvaluationResult> {
    return buildAiEvaluationFromGradingV2({
      snapshot: input.form_snapshot,
      objective: input.objective_result,
      writingDrafts: input.writing_drafts,
      elapsedSeconds: input.elapsed_seconds,
      gradedAt: new Date().toISOString(),
      provider: 'deterministic_fixture',
      model: 'fixture-ai-grader-v2',
      provenance: 'fixture',
      rawGrading: buildFixtureAiGradingV2(input.objective_result, input.writing_drafts),
    });
  }
}
