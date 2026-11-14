import { z } from 'zod';
import { id, instant } from '../../../bootstrap/input';
import { assessmentOutput, noteOutput, planOutput } from '../../../bootstrap/output-schemas';
import { stageSummaryOutput } from './stage-progress.contract';

export const teachingContextOutput = z
  .object({
    enrollment_id: id,
    student_name: z.string(),
    target_description: z.string(),
    mentor_id: id,
    mentor_name: z.string(),
    current_plan: z.object({ plan: planOutput, progress: stageSummaryOutput }).strict().nullable(),
    latest_assessment: assessmentOutput.nullable(),
    recent_lessons: z
      .array(
        z
          .object({
            id,
            starts_at: instant,
            ends_at: instant,
            teacher_name: z.string(),
            note: noteOutput,
          })
          .strict(),
      )
      .max(5),
  })
  .strict();
