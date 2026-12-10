import { z } from 'zod';
import {
  emailInput,
  httpsPublicUrl,
  id,
  newPassword,
  pageInput,
  text,
  version,
} from '../../bootstrap/input';
import { sessionOutput } from '../../bootstrap/output-schemas';

export const DEFAULT_STUDENT_MOTIVATION = 'Chưa chọn (sẽ thiết lập khi bắt đầu học)';
export const DEFAULT_STUDENT_AVAILABILITY = 'Linh hoạt (sẽ thiết lập khi bắt đầu học)';
export const PLACEHOLDER_STUDENT_MOTIVATIONS: readonly string[] = [
  DEFAULT_STUDENT_MOTIVATION,
  'Đăng ký học tiếng Anh qua Google',
];

const common = {
  display_name: text(120),
  email: emailInput,
  consent: z.literal(true),
};
export const admissionInput = z.discriminatedUnion('kind', [
  z
    .object({
      ...common,
      kind: z.literal('student'),
      motivation: text(2000).optional(),
      availability: text(500).optional(),
      password: newPassword.meta({ writeOnly: true }).optional(),
    })
    .strict(),
  z
    .object({
      ...common,
      kind: z.literal('tutor'),
      motivation: text(2000),
      availability: text(500),
      specialties: text(500),
      experience_years: z.number().int().min(0).max(60),
      profile_url: httpsPublicUrl.optional(),
    })
    .strict(),
]);
export const admissionStatus = z.enum(['pending', 'needs_information', 'accepted', 'rejected']);
export const admissionQuery = pageInput
  .extend({
    kind: z.enum(['student', 'tutor']).optional(),
    status: admissionStatus.optional(),
    q: text(120).optional(),
  })
  .strict();
export const decisionInput = z.union([
  z
    .object({
      status: z.literal('accepted'),
      version,
      note: text(2000),
      temporary_password: newPassword,
    })
    .strict(),
  z
    .object({
      status: z.literal('accepted'),
      version,
      note: text(2000),
      email_verified: z.literal(true),
    })
    .strict(),
  z
    .object({ status: z.enum(['needs_information', 'rejected']), version, note: text(2000) })
    .strict(),
]);
export const receiptOutput = z.object({ receipt_code: id, status: admissionStatus }).strict();
export const signupEmailInput = z.object({ email: emailInput }).strict();
export const verifyEmailInput = z
  .object({
    token: z
      .string()
      .regex(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.[a-f0-9]{64}$/)
      .meta({ writeOnly: true }),
  })
  .strict();
export const resendEmailInput = z
  .object({ email: emailInput, password: newPassword.meta({ writeOnly: true }) })
  .strict();
export const verifyEmailOutput = sessionOutput.extend({ email: z.email() }).strict();
export const resubmitTokenHex = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .meta({ writeOnly: true });
export const resubmitGetQuery = z
  .object({
    token: resubmitTokenHex.optional(),
  })
  .strict();
export const resubmitInfoOutput = z
  .object({
    id,
    kind: z.enum(['student', 'tutor']),
    display_name: z.string(),
    review_note: z.string().nullable(),
    motivation: z.string(),
    availability: z.string(),
    specialties: z.string().nullable(),
    experience_years: z.number().nullable(),
    profile_url: z.string().nullable(),
    expires_at: z.iso.datetime({ offset: true }),
  })
  .strict();
export const resubmitInput = z
  .object({
    token: resubmitTokenHex,
    motivation: text(2000),
    availability: text(500),
    specialties: text(500).optional(),
    experience_years: z.number().int().min(0).max(60).optional(),
    profile_url: httpsPublicUrl.nullable().optional(),
  })
  .strict();
export const admissionOutput = z
  .object({
    id,
    kind: z.enum(['student', 'tutor']),
    display_name: z.string(),
    email: z.email(),
    motivation: z.string(),
    availability: z.string(),
    specialties: z.string().nullable(),
    experience_years: z.number().nullable(),
    profile_url: z.string().nullable(),
    status: admissionStatus,
    review_note: z.string().nullable(),
    user_id: id.nullable(),
    has_applicant_password: z.boolean(),
    version,
    created_at: z.iso.datetime({ offset: true }),
    reviewed_at: z.iso.datetime({ offset: true }).nullable(),
  })
  .strict();
export const admissionCountsOutput = z
  .object({
    pending: z.number().int().nonnegative(),
    needs_information: z.number().int().nonnegative(),
    accepted: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
  })
  .strict();
export const admissionPageOutput = z
  .object({
    items: z.array(admissionOutput),
    next_cursor: z.string().nullable(),
    counts_by_status: admissionCountsOutput.optional(),
  })
  .strict();
export type AdmissionInput = z.infer<typeof admissionInput>;
export type Admission = z.infer<typeof admissionOutput>;
export type AdmissionQuery = z.infer<typeof admissionQuery>;
export type DecisionInput = z.infer<typeof decisionInput>;
export type ResubmitInput = z.infer<typeof resubmitInput>;
export type ResubmitInfo = z.infer<typeof resubmitInfoOutput>;
