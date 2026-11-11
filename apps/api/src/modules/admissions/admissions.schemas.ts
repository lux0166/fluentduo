import { z } from 'zod';
import { id, pageInput, text, version } from '../../bootstrap/input';

const common = {
  display_name: text(120),
  email: z
    .string()
    .trim()
    .pipe(z.email().max(254))
    .transform((value) => value.toLowerCase()),
  motivation: text(2000),
  availability: text(500),
  consent: z.literal(true),
};
const profileUrl = z
  .url()
  .max(2000)
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  });
export const admissionInput = z.discriminatedUnion('kind', [
  z.object({ ...common, kind: z.literal('student') }).strict(),
  z
    .object({
      ...common,
      kind: z.literal('tutor'),
      specialties: text(500),
      experience_years: z.number().int().min(0).max(60),
      profile_url: profileUrl.optional(),
    })
    .strict(),
]);
export const admissionStatus = z.enum(['pending', 'needs_information', 'accepted', 'rejected']);
export const admissionQuery = pageInput
  .extend({
    kind: z.enum(['student', 'tutor']).optional(),
    status: admissionStatus.optional(),
  })
  .strict();
export const decisionInput = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('accepted'),
      version,
      note: text(2000),
      temporary_password: z.string().min(12).max(128),
    })
    .strict(),
  z
    .object({ status: z.enum(['needs_information', 'rejected']), version, note: text(2000) })
    .strict(),
]);
export const receiptOutput = z.object({ receipt_code: id, status: z.literal('pending') });
export const admissionOutput = z.object({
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
  version,
  created_at: z.iso.datetime(),
  reviewed_at: z.iso.datetime().nullable(),
});
export type AdmissionInput = z.infer<typeof admissionInput>;
export type Admission = z.infer<typeof admissionOutput>;
export type AdmissionQuery = z.infer<typeof admissionQuery>;
export type DecisionInput = z.infer<typeof decisionInput>;
