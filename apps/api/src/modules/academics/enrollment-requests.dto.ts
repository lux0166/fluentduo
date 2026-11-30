import { z } from 'zod';
import { id, instant, text, version } from '../../bootstrap/input';

export const enrollmentSelection = z.strictObject({ course_id: id, mentor_id: id });
export const enrollmentSelectionUpdate = z.union([
  enrollmentSelection.extend({ version }),
  z.strictObject({ action: z.literal('withdraw'), version }),
]);
export const enrollmentRequestReview = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('approve'), version }),
  z.strictObject({ action: z.literal('needs_change'), version, reason: text(1000) }),
]);
export const enrollmentRequestOutput = enrollmentSelection.extend({
  id,
  student_id: id,
  student_name: z.string(),
  course_name: z.string(),
  mentor_name: z.string(),
  status: z.enum(['pending', 'needs_change', 'approved', 'withdrawn']),
  enrollment_id: id.nullable(),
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

export type EnrollmentSelection = z.infer<typeof enrollmentSelection>;
export type EnrollmentSelectionUpdate = z.infer<typeof enrollmentSelectionUpdate>;
export type EnrollmentRequestReview = z.infer<typeof enrollmentRequestReview>;
export type EnrollmentRequest = z.infer<typeof enrollmentRequestOutput>;
