import { z } from 'zod';
import { id, instant, pageInput, version } from '../../bootstrap/input';

export const ENROLLMENT_CHANGE_KINDS = ['change_mentor', 'pause', 'resume'] as const;
export const ENROLLMENT_CHANGE_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'] as const;

export const createEnrollmentChangeRequestInput = z
  .object({
    kind: z.enum(ENROLLMENT_CHANGE_KINDS),
    requested_mentor_id: id.nullable().optional(),
    pause_until: z.iso.date().nullable().optional(),
    reason: z.string().trim().min(3).max(1000),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.kind === 'change_mentor' && !val.requested_mentor_id) {
      ctx.addIssue({
        code: 'custom',
        path: ['requested_mentor_id'],
        message: 'Requested mentor is required for change_mentor',
      });
    }
    if (val.kind !== 'change_mentor' && val.requested_mentor_id) {
      ctx.addIssue({
        code: 'custom',
        path: ['requested_mentor_id'],
        message: 'Requested mentor is only allowed for change_mentor',
      });
    }
    if (val.kind !== 'pause' && val.pause_until) {
      ctx.addIssue({
        code: 'custom',
        path: ['pause_until'],
        message: 'pause_until is only allowed for pause',
      });
    }
  });

export const adminEnrollmentChangeQuery = pageInput
  .extend({
    status: z.enum(ENROLLMENT_CHANGE_STATUSES).optional(),
    kind: z.enum(ENROLLMENT_CHANGE_KINDS).optional(),
  })
  .strict();

export const reviewEnrollmentChangeRequestInput = z
  .object({
    action: z.enum(['approve', 'reject']),
    version,
    admin_note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const withdrawEnrollmentChangeRequestInput = z
  .object({
    version,
  })
  .strict();

export const enrollmentChangeRequestOutput = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    student_name: z.string(),
    course_title: z.string(),
    current_mentor_id: id,
    current_mentor_name: z.string(),
    enrollment_status: z.enum(['active', 'paused', 'closed']),
    kind: z.enum(ENROLLMENT_CHANGE_KINDS),
    requested_mentor_id: id.nullable(),
    requested_mentor_name: z.string().nullable(),
    pause_until: z.iso.date().nullable(),
    reason: z.string(),
    status: z.enum(ENROLLMENT_CHANGE_STATUSES),
    admin_note: z.string().nullable(),
    reviewed_by: id.nullable(),
    reviewed_by_name: z.string().nullable(),
    reviewed_at: instant.nullable(),
    version,
    created_at: instant,
  })
  .strict();

export type EnrollmentChangeKind = (typeof ENROLLMENT_CHANGE_KINDS)[number];
export type EnrollmentChangeStatus = (typeof ENROLLMENT_CHANGE_STATUSES)[number];
export type EnrollmentChangeRequestDto = z.infer<typeof enrollmentChangeRequestOutput>;
