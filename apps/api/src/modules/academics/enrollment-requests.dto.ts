import { z } from 'zod';
import { id, instant, text, version } from '../../bootstrap/input';
import { COURSE_CEFR_LEVELS } from './academics.dto';
import { ONBOARDING_POLICIES } from './onboarding.policy';

export const ENROLLMENT_REQUEST_KINDS = ['trial', 'standard', 'upgrade'] as const;
export const enrollmentRequestKind = z.enum(ENROLLMENT_REQUEST_KINDS);

export const enrollmentSelection = z.strictObject({
  course_id: id,
  mentor_id: id,
  request_kind: enrollmentRequestKind.optional(),
});
export const initialTrialSlotInput = z.strictObject({
  availability_id: id,
  starts_at: instant,
});
export const enrollmentSubmission = enrollmentSelection
  .extend({
    initial_slot: initialTrialSlotInput.optional(),
  })
  .refine((v) => !v.initial_slot || v.request_kind === 'trial', {
    path: ['initial_slot'],
  });
export const enrollmentSelectionUpdate = z.union([
  enrollmentSelection.extend({ version }),
  z.strictObject({ action: z.literal('withdraw'), version }),
]);
export const enrollmentRequestReview = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('approve'), version }),
  z.strictObject({ action: z.literal('needs_change'), version, reason: text(1000) }),
]);
export const enrollmentRequestOutput = z.strictObject({
  id,
  student_id: id,
  course_id: id,
  mentor_id: id,
  request_kind: enrollmentRequestKind.optional(),
  student_name: z.string(),
  course_name: z.string(),
  mentor_name: z.string(),
  status: z.enum(['pending', 'needs_change', 'approved', 'withdrawn']),
  enrollment_id: id.nullable(),
  booked_lesson_id: id.optional(),
  reason: z.string().nullable(),
  version,
  created_at: instant,
});
export const firstPurchaseOutput = z.strictObject({
  course_id: id.nullable(),
  request: enrollmentRequestOutput.nullable(),
  paid: z.boolean().optional(),
});
export const firstPurchaseMetricsOutput = z.strictObject({
  pending: z.number().int().nonnegative(),
  approved: z.number().int().nonnegative(),
  average_approval_minutes: z.number().nonnegative().nullable(),
  mature_requests: z.number().int().nonnegative(),
  completed_within_14_days: z.number().int().nonnegative(),
  paid: z.number().int().nonnegative(),
  paid_without_booking: z.number().int().nonnegative(),
});

const studentCatalogSyllabusItemOutput = z
  .object({
    title: z.string(),
    description: z.string().nullable().optional(),
    lessons_count: z.number().int().positive().nullable().optional(),
  })
  .strict();

export const studentCatalogCourseOutput = z.strictObject({
  id,
  code: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  cefr_from: z.enum(COURSE_CEFR_LEVELS).nullable(),
  cefr_to: z.enum(COURSE_CEFR_LEVELS).nullable(),
  package_units: z.number().int().nonnegative(),
  lesson_duration_minutes: z.number().int().positive(),
  price_vnd: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  onboarding_policy: z.enum(ONBOARDING_POLICIES),
  syllabus_json: z.array(studentCatalogSyllabusItemOutput),
  active: z.boolean(),
  version,
  created_at: instant,
  is_trial_eligible: z.boolean(),
  already_enrolled: z.boolean(),
  active_enrollment_id: id.nullable(),
});

export const studentCatalogOutput = z.strictObject({
  items: z.array(studentCatalogCourseOutput),
  trial_used: z.boolean(),
});

export type EnrollmentRequestKind = z.infer<typeof enrollmentRequestKind>;
export type EnrollmentSelection = z.infer<typeof enrollmentSelection>;
export type EnrollmentSubmission = z.infer<typeof enrollmentSubmission>;
export type EnrollmentSelectionUpdate = z.infer<typeof enrollmentSelectionUpdate>;
export type EnrollmentRequestReview = z.infer<typeof enrollmentRequestReview>;
export type EnrollmentRequest = z.infer<typeof enrollmentRequestOutput>;
export type StudentCatalog = z.infer<typeof studentCatalogOutput>;
