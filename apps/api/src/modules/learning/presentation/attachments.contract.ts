import { z } from 'zod';
import { id, instant } from '../../../bootstrap/input';

export const attachmentOwnerKindSchema = z.enum([
  'assignment',
  'submission',
  'lesson',
  'lesson_note',
  'library_resource',
  'chat_thread',
]);

export const learningAttachmentOutput = z
  .object({
    id,
    owner_kind: attachmentOwnerKindSchema,
    owner_id: id,
    assignment_id: id.nullable(),
    lesson_id: id.nullable().optional(),
    resource_id: id.nullable().optional(),
    file_name: z.string().min(1).max(180),
    mime_type: z.string().min(1).max(128),
    size_bytes: z.number().int().positive(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    uploaded_by: id,
    created_at: instant,
    content_url: z.string().min(1),
    download_url: z.string().min(1),
    can_delete: z.boolean(),
  })
  .strict();

export const learningAttachmentListOutput = z
  .object({
    items: z.array(learningAttachmentOutput),
    max_attachments: z.number().int().positive(),
    max_upload_bytes: z.number().int().positive(),
    storage_enabled: z.boolean(),
  })
  .strict();

export const attachmentContentQuery = z
  .object({
    download: z.enum(['0', '1', 'true', 'false']).optional(),
  })
  .strict();

export type LearningAttachmentView = z.infer<typeof learningAttachmentOutput>;
export type LearningAttachmentListView = z.infer<typeof learningAttachmentListOutput>;
