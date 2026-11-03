import { z } from 'zod';
import { id, instant, pageInput, searchText, text, version } from '../../../bootstrap/input';
export const competencyCode = z.string().regex(/^[a-z][a-z0-9_]{1,63}$/);
export const contentInput = z
  .object({
    competency_code: competencyCode,
    title: text(250),
    prompt: text(10000),
    options: z.array(text(1000)).min(2).max(6),
    correct_index: z.number().int().min(0).max(5),
    explanation: text(2000),
    support_level: z.enum(['diagnostic', 'guided', 'independent']),
    estimated_minutes: z.number().int().min(1).max(60),
  })
  .strict()
  .refine(
    (value) =>
      value.correct_index < value.options.length &&
      new Set(value.options).size === value.options.length,
  );
export const contentEdit = contentInput.safeExtend({ version });
export const contentAction = z.object({ version }).strict();
export const contentQuery = pageInput
  .extend({
    competency_code: competencyCode.optional(),
    q: searchText.optional(),
    status: z.enum(['draft', 'published', 'retired']).optional(),
    support_level: z.enum(['diagnostic', 'guided', 'independent']).optional(),
  })
  .strict();
export const contentOutput = z
  .object({
    id,
    author_id: id,
    competency_code: competencyCode,
    title: z.string(),
    prompt: z.string(),
    options: z.array(z.string()),
    correct_index: z.number().int().nullable(),
    explanation: z.string().nullable(),
    support_level: z.enum(['diagnostic', 'guided', 'independent']),
    estimated_minutes: z.number().int(),
    status: z.enum(['draft', 'published', 'retired']),
    version,
    created_at: instant,
  })
  .strict();
export const contentPage = z
  .object({ items: z.array(contentOutput), next_cursor: z.string().nullable() })
  .strict();
export type ContentInput = z.infer<typeof contentInput>;
export type ContentEdit = z.infer<typeof contentEdit>;
export type ContentQuery = z.infer<typeof contentQuery>;
