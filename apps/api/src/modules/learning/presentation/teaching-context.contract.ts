import { z } from 'zod';
import { id, instant } from '../../../bootstrap/input';
import {
  assessmentOutput,
  noteOutput,
  planItemOutput,
  planOutput,
} from '../../../bootstrap/output-schemas';
import { goalRequirementOutput } from './rubric.contract';
import { stageSummaryOutput } from './stage-progress.contract';

const contextPlanOutput = planOutput
  .extend({
    items: z.array(
      planItemOutput.extend({ goal_requirement: goalRequirementOutput.nullable() }).strict(),
    ),
  })
  .strict();

export const teachingContextOutput = z
  .object({
    enrollment_id: id,
    student_name: z.string(),
    target_description: z.string(),
    mentor_id: id,
    mentor_name: z.string(),
    current_plan: z
      .object({ plan: contextPlanOutput, progress: stageSummaryOutput })
      .strict()
      .nullable(),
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
