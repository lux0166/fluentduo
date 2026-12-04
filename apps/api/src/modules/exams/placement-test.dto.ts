import { z } from 'zod';
import { SKILLS } from '../learning/learning.public';
import { CEFR_LEVELS, EXAM_QUESTION_TYPES } from './exams.dto';

export const PLACEMENT_TRACKS = ['general', 'business', 'ielts', 'schools'] as const;
export type PlacementTrack = (typeof PLACEMENT_TRACKS)[number];

export const PLACEMENT_ESTIMATED_LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type PlacementEstimatedLevel = (typeof PLACEMENT_ESTIMATED_LEVELS)[number];

export const PLACEMENT_TARGET_LEVELS = ['A2', 'B1', 'B2', 'C1'] as const;
export type PlacementTargetLevel = (typeof PLACEMENT_TARGET_LEVELS)[number];

export const placementTestQuery = z
  .object({
    track: z.enum(PLACEMENT_TRACKS).default('general'),
  })
  .strict();

export const placementTestSubmitInput = z
  .object({
    track: z.enum(PLACEMENT_TRACKS),
    answers: z.record(z.string().min(1).max(128), z.string().max(500)),
  })
  .strict();

export const placementTestPaperRefOutput = z.object({
  paper_id: z.string(),
  title: z.string(),
  cefr_level: z.enum(CEFR_LEVELS),
  r2_key: z.string().nullable(),
});

export const placementTestOptionOutput = z.object({
  key: z.string(),
  text: z.string(),
});

export const placementTestQuestionOutput = z.object({
  id: z.string(),
  paper_id: z.string(),
  order_index: z.number().int(),
  cefr_level: z.enum(CEFR_LEVELS),
  skill: z.enum(SKILLS),
  question_type: z.enum(EXAM_QUESTION_TYPES),
  passage: z.string().nullable(),
  prompt: z.string(),
  options: z.array(placementTestOptionOutput),
  points: z.number().int(),
});

export const placementTestOutput = z.object({
  track: z.enum(PLACEMENT_TRACKS),
  title: z.string(),
  subtitle: z.string(),
  estimated_minutes: z.number().int(),
  source: z.enum(['r2', 'database']),
  r2_papers_used: z.array(placementTestPaperRefOutput),
  questions: z.array(placementTestQuestionOutput),
});

export const placementTestCefrStatOutput = z.object({
  cefr_level: z.enum(CEFR_LEVELS),
  correct: z.number().int(),
  total: z.number().int(),
  percent: z.number().int(),
});

export const placementTestSkillStatOutput = z.object({
  skill: z.enum(SKILLS),
  correct: z.number().int(),
  total: z.number().int(),
  percent: z.number().int(),
});

export const placementTestReviewOutput = z.object({
  id: z.string(),
  cefr_level: z.enum(CEFR_LEVELS),
  skill: z.enum(SKILLS),
  prompt: z.string(),
  user_answer: z.string(),
  correct_answer: z.string(),
  is_correct: z.boolean(),
  explanation: z.string(),
});

export const placementTestSubmitOutput = z.object({
  track: z.enum(PLACEMENT_TRACKS),
  source: z.enum(['r2', 'database']),
  score: z.number().int(),
  total_points: z.number().int(),
  percent: z.number().int(),
  correct_count: z.number().int(),
  total_questions: z.number().int(),
  estimated_level: z.enum(PLACEMENT_ESTIMATED_LEVELS),
  recommended_target_level: z.enum(PLACEMENT_TARGET_LEVELS),
  cefr_breakdown: z.array(placementTestCefrStatOutput),
  skill_breakdown: z.array(placementTestSkillStatOutput),
  question_reviews: z.array(placementTestReviewOutput),
});
