import { z } from 'zod';
import { id, instant } from '../../bootstrap/input';
import { SKILLS } from '../learning/learning.public';

const skillSchema = z.enum(SKILLS);

export const KNOWLEDGE_NODE_KINDS = [
  'center',
  'skill',
  'criterion',
  'goal',
  'fsrs_card',
  'lesson_error',
  'takeaway',
] as const;
export type KnowledgeNodeKind = (typeof KNOWLEDGE_NODE_KINDS)[number];

export const KNOWLEDGE_MASTERY_STATES = ['mastered', 'in_progress', 'weak', 'unassessed'] as const;
export type KnowledgeMasteryState = (typeof KNOWLEDGE_MASTERY_STATES)[number];

export const KNOWLEDGE_ACTION_KINDS = [
  'review_fsrs',
  'practice_error',
  'practice_goal',
  'practice_skill',
  'conversation_speaking',
  'view_plan',
  'none',
] as const;
export type KnowledgeActionKind = (typeof KNOWLEDGE_ACTION_KINDS)[number];

export const knowledgeNodeDetailSchema = z
  .object({
    subtitle: z.string(),
    original_text: z.string().nullable(),
    corrected_text: z.string().nullable(),
    explanation: z.string().nullable(),
    score_display: z.string().nullable(),
    fsrs_retrievability: z.number().min(0).max(1).nullable(),
    fsrs_stability_days: z.number().min(0).nullable(),
    fsrs_state: z.string().nullable(),
    fsrs_due: z.boolean().nullable(),
    lapses: z.number().int().min(0).nullable(),
    attainment: z.string().nullable(),
    error_count: z.number().int().min(0).nullable(),
  })
  .strict();
export type KnowledgeNodeDetail = z.infer<typeof knowledgeNodeDetailSchema>;

export const knowledgeNodeActionSchema = z
  .object({
    kind: z.enum(KNOWLEDGE_ACTION_KINDS),
    label: z.string(),
    skill: skillSchema.nullable(),
    goal_id: id.nullable(),
    error_id: id.nullable(),
    takeaway_id: id.nullable(),
    topic_hint: z.string().nullable(),
  })
  .strict();
export type KnowledgeNodeAction = z.infer<typeof knowledgeNodeActionSchema>;

export const knowledgeGraphNodeSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    short_label: z.string().min(1),
    kind: z.enum(KNOWLEDGE_NODE_KINDS),
    skill: skillSchema.nullable(),
    mastery_state: z.enum(KNOWLEDGE_MASTERY_STATES),
    mastery_score: z.number().min(0).max(100).nullable(),
    hub: z.boolean(),
    x: z.number(),
    y: z.number(),
    z: z.number(),
    r: z.number().positive(),
    category: z.string().nullable(),
    detail: knowledgeNodeDetailSchema,
    action: knowledgeNodeActionSchema.nullable(),
  })
  .strict();
export type KnowledgeGraphNode = z.infer<typeof knowledgeGraphNodeSchema>;

export const knowledgeGraphEdgeSchema = z
  .object({
    source: z.string().min(1),
    target: z.string().min(1),
    weight: z.union([z.literal(1), z.literal(3)]),
    relation: z.enum(['hierarchy', 'cross_impact', 'evidence']),
  })
  .strict();
export type KnowledgeGraphEdge = z.infer<typeof knowledgeGraphEdgeSchema>;

export const knowledgeGraphCountsByStateSchema = z
  .object({
    mastered: z.number().int().min(0),
    in_progress: z.number().int().min(0),
    weak: z.number().int().min(0),
    unassessed: z.number().int().min(0),
  })
  .strict();

export const knowledgeGraphCountsBySkillSchema = z
  .object({
    listening: z.number().int().min(0),
    speaking: z.number().int().min(0),
    reading: z.number().int().min(0),
    writing: z.number().int().min(0),
  })
  .strict();

export const knowledgeGraphSummarySchema = z
  .object({
    total_nodes: z.number().int().min(0),
    counts_by_state: knowledgeGraphCountsByStateSchema,
    counts_by_skill: knowledgeGraphCountsBySkillSchema,
    at_risk_fsrs_count: z.number().int().min(0),
    due_fsrs_count: z.number().int().min(0),
    top_strengths: z.array(z.string()).max(4),
    top_weaknesses: z.array(z.string()).max(4),
    rubric_version: z.string(),
    rubric_title: z.string(),
  })
  .strict();
export type KnowledgeGraphSummary = z.infer<typeof knowledgeGraphSummarySchema>;

export const knowledgeGraphOutput = z
  .object({
    enrollment_id: id,
    course_title: z.string(),
    learner_label: z.string(),
    generated_at: instant,
    summary: knowledgeGraphSummarySchema,
    nodes: z.array(knowledgeGraphNodeSchema),
    edges: z.array(knowledgeGraphEdgeSchema),
  })
  .strict();
export type KnowledgeGraphView = z.infer<typeof knowledgeGraphOutput>;

/**
 * Compact, PII-scrubbed snapshot using discrete buckets (no timestamps or volatile decimals)
 * so AI prompt dedup hashes remain stable across minute boundaries.
 */
export const knowledgeGraphAiSnapshotSchema = z
  .object({
    skill_summary: z
      .array(
        z
          .object({
            skill: skillSchema,
            mastery_state: z.enum(KNOWLEDGE_MASTERY_STATES),
            score_bucket: z.enum(['low', 'mid', 'high', 'unassessed']),
            at_risk_cards: z.number().int().min(0),
          })
          .strict(),
      )
      .max(4),
    weak_criteria: z
      .array(
        z
          .object({
            skill: skillSchema,
            criterion_code: z.string().max(64),
            title: z.string().max(120),
          })
          .strict(),
      )
      .max(6),
    recurring_errors: z
      .array(
        z
          .object({
            skill: skillSchema,
            category: z.string().max(40),
            pattern: z.string().max(140),
            count: z.number().int().min(1),
          })
          .strict(),
      )
      .max(6),
    at_risk_fsrs_topics: z
      .array(
        z
          .object({
            skill: skillSchema,
            category: z.string().max(40),
            risk_bucket: z.enum(['due_now', 'at_risk']),
            label: z.string().max(140),
          })
          .strict(),
      )
      .max(6),
    mastered_highlights: z
      .array(
        z
          .object({
            skill: skillSchema,
            label: z.string().max(120),
          })
          .strict(),
      )
      .max(4),
  })
  .strict();
export type KnowledgeGraphAiSnapshot = z.infer<typeof knowledgeGraphAiSnapshotSchema>;
