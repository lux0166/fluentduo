import { z } from 'zod';
import { id, instant, text, version } from '../../../bootstrap/input';
import { pageOf, planItemOutput } from '../../../bootstrap/output-schemas';

export const attainment = z.enum(['needs_practice', 'with_support', 'independent']);
export const evidenceKind = z.enum(['lesson', 'submission', 'assessment']);
export const evidenceInput = z
  .object({
    source_kind: evidenceKind,
    source_id: id,
    source_version: version,
    attainment,
    comment: text(2000),
  })
  .strict();
export const evidenceOutput = z
  .object({
    id,
    item_id: id,
    source_kind: evidenceKind,
    source_id: id,
    activity_id: id,
    source_version: version,
    submission_attempt_no: z.number().int().positive().nullable(),
    source_excerpt: z.string(),
    source_score: z.number().min(0).max(100).nullable(),
    source_rubric_version: z.string().nullable().optional(),
    source_unit_label: z.string().nullable().optional(),
    attainment,
    comment: z.string(),
    recorded_by: id,
    recorded_by_name: z.string(),
    created_at: instant,
  })
  .strict();
export const goalReference = planItemOutput
  .extend({ plan_id: id, plan_revision: z.number().int().positive() })
  .strict();
export const sourceOption = z
  .object({
    source_kind: evidenceKind,
    source_id: id,
    source_version: version,
    title: z.string(),
    submission_attempt_no: z.number().int().positive().nullable(),
    source_excerpt: z.string(),
    source_score: z.number().min(0).max(100).nullable(),
    source_rubric_version: z.string().nullable().optional(),
    source_unit_label: z.string().nullable().optional(),
  })
  .strict();
export const evidencePage = pageOf(evidenceOutput)
  .extend({
    lineage: z
      .array(
        z
          .object({
            item_id: id,
            plan_id: id,
            revision: z.number().int().positive(),
            objective: z.string(),
          })
          .strict(),
      )
      .max(100),
    lineage_truncated: z.boolean(),
    source_options: z.array(sourceOption).max(30),
  })
  .strict();
export const goalLinksInput = z
  .object({ version, item_ids: z.array(id).max(100) })
  .strict()
  .refine((value) => new Set(value.item_ids).size === value.item_ids.length);
export const goalLinksOutput = z
  .object({
    version,
    can_edit: z.boolean(),
    source: sourceOption.nullable(),
    items: z
      .array(
        goalReference
          .extend({ evidence: evidenceOutput.nullable(), can_record: z.boolean() })
          .strict(),
      )
      .max(100),
    available_items: z.array(goalReference).max(100),
  })
  .strict();
export type EvidenceInput = z.infer<typeof evidenceInput>;
export type EvidenceKind = z.infer<typeof evidenceKind>;
export type GoalLinksInput = z.infer<typeof goalLinksInput>;
