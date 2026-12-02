import { z } from 'zod';
import { id, instant, pageInput, text, version } from '../../../bootstrap/input';
import { SKILLS } from '../domain/learning-policy';

export const RESOURCE_VISIBILITIES = ['private', 'shared_center'] as const;
export const RESOURCE_KINDS = ['assignment_template', 'lesson_material', 'worksheet'] as const;

const contentJson = z
  .record(z.string(), z.unknown())
  .refine((val) => JSON.stringify(val).length <= 32768, 'content_json exceeds maximum size');

export const teachingResourceInput = z
  .object({
    visibility: z.enum(RESOURCE_VISIBILITIES).default('private'),
    kind: z.enum(RESOURCE_KINDS),
    title: text(200),
    skill: z.enum(SKILLS).nullable().optional().default(null),
    cefr_level: z.string().trim().min(1).max(32).nullable().optional().default(null),
    content_json: contentJson.default({}),
  })
  .strict();

export const teachingResourceEditInput = z
  .object({
    visibility: z.enum(RESOURCE_VISIBILITIES).optional(),
    kind: z.enum(RESOURCE_KINDS).optional(),
    title: text(200).optional(),
    skill: z.enum(SKILLS).nullable().optional(),
    cefr_level: z.string().trim().min(1).max(32).nullable().optional(),
    content_json: contentJson.optional(),
    version,
  })
  .strict()
  .refine(
    (value) =>
      value.visibility !== undefined ||
      value.kind !== undefined ||
      value.title !== undefined ||
      value.skill !== undefined ||
      value.cefr_level !== undefined ||
      value.content_json !== undefined,
  );

export const teachingResourceQuery = pageInput
  .extend({
    kind: z.enum(RESOURCE_KINDS).optional(),
    visibility: z.enum(RESOURCE_VISIBILITIES).optional(),
    skill: z.enum(SKILLS).optional(),
    cefr_level: z.string().trim().min(1).max(32).optional(),
    q: z.string().trim().max(100).optional(),
  })
  .strict();

export const cloneTemplateInput = z
  .object({
    enrollment_id: id,
    lesson_id: id.optional(),
    title: text(250).optional(),
    instructions: text(10000).optional(),
    focus_skill: z.enum(SKILLS).nullable().optional(),
    due_at: instant,
  })
  .strict();

export const teachingResourceOutput = z
  .object({
    id,
    owner_id: id,
    visibility: z.enum(RESOURCE_VISIBILITIES),
    kind: z.enum(RESOURCE_KINDS),
    title: z.string(),
    skill: z.enum(SKILLS).nullable(),
    cefr_level: z.string().nullable(),
    content_json: z.record(z.string(), z.unknown()),
    version,
    created_at: instant,
    updated_at: instant,
    can_edit: z.boolean(),
  })
  .strict();

export type TeachingResourceInput = z.infer<typeof teachingResourceInput>;
export type TeachingResourceEditInput = z.infer<typeof teachingResourceEditInput>;
export type TeachingResourceQuery = z.infer<typeof teachingResourceQuery>;
export type CloneTemplateInput = z.infer<typeof cloneTemplateInput>;
export type TeachingResourceOutput = z.infer<typeof teachingResourceOutput>;
