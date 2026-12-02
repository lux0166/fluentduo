import { z } from 'zod';
import { id, pageInput, text, version } from '../../bootstrap/input';
import { ONBOARDING_POLICIES } from './onboarding.policy';

export const onboardingPolicyInput = z.enum(ONBOARDING_POLICIES);
export const courseInput = z
  .object({
    code: text(40),
    title: text(200),
    package_units: z.number().int().min(1).max(1000),
    price_vnd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    onboarding_policy: onboardingPolicyInput.default('flexible'),
  })
  .strict();
export const coursePatch = z
  .object({
    title: text(200).optional(),
    package_units: z.number().int().min(1).max(1000).optional(),
    price_vnd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    onboarding_policy: onboardingPolicyInput.optional(),
    active: z.boolean().optional(),
    version,
    reason: text(1000),
  })
  .strict()
  .refine(
    (v) =>
      v.title !== undefined ||
      v.package_units !== undefined ||
      v.price_vnd !== undefined ||
      v.onboarding_policy !== undefined ||
      v.active !== undefined,
  );
export const courseQuery = pageInput
  .extend({ status: z.enum(['active', 'inactive']).optional(), q: text(120).optional() })
  .strict();
export const teacherQuery = pageInput
  .extend({ first_purchase: z.literal('true').optional() })
  .strict();
export const enrollmentInput = z
  .object({
    student_id: id,
    mentor_id: id,
    course_id: id,
    onboarding_policy: onboardingPolicyInput.optional(),
  })
  .strict();
export const enrollmentQuery = pageInput
  .extend({
    student_id: id.optional(),
    status: z.enum(['active', 'paused', 'closed']).optional(),
    q: text(120).optional(),
    role: z.enum(['admin', 'teacher', 'student']).optional(),
    low_credits: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .strict();
export const enrollmentPatch = z
  .object({
    status: z.enum(['active', 'paused', 'closed']).optional(),
    mentor_id: id.optional(),
    learner_consented_to_mentor_change: z.literal(true).optional(),
    onboarding_policy: onboardingPolicyInput.optional(),
    version,
    reason: text(1000),
  })
  .strict()
  .refine(
    (v) => v.status !== undefined || v.mentor_id !== undefined || v.onboarding_policy !== undefined,
  );
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const STUDY_SKILLS = ['speaking', 'listening', 'reading', 'writing', 'vocabulary'] as const;

export const studentPatch = z
  .object({
    contact: z
      .string()
      .trim()
      .max(300)
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    target_description: z.string().trim().max(2000).optional(),
    weekly_study_goal_days: z.number().int().min(1).max(7).optional(),
    cefr_target: z.enum(CEFR_LEVELS).nullable().optional(),
    target_deadline: z.iso.date().nullable().optional(),
    preferred_skills: z
      .array(z.enum(STUDY_SKILLS))
      .max(5)
      .transform((skills) => [...new Set(skills)])
      .optional(),
    version,
  })
  .strict()
  .refine(
    (v) =>
      v.contact !== undefined ||
      v.target_description !== undefined ||
      v.weekly_study_goal_days !== undefined ||
      v.cefr_target !== undefined ||
      v.target_deadline !== undefined ||
      v.preferred_skills !== undefined,
  );
export const teacherProfilePatch = z
  .object({
    default_meeting_url: z
      .union([z.url().max(2048), z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable(),
    version,
  })
  .strict();

export const teacherPayoutAccountPatch = z
  .object({
    bank_bin: z
      .string()
      .trim()
      .max(20)
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    bank_name: text(120),
    bank_account_number: text(64),
    bank_account_holder: text(120),
    version,
  })
  .strict();

export const adminTeacherProfilePatch = z
  .object({
    bio: z.string().trim().max(2000).optional(),
    specialties: z.string().trim().max(500).optional(),
    experience_years: z.number().int().min(0).max(60).optional(),
    profile_url: z
      .union([
        z
          .url()
          .max(2048)
          .refine((value) => value.startsWith('https://'), 'HTTPS URL required'),
        z.literal(''),
      ])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    hourly_rate_vnd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable().optional(),
    version,
  })
  .strict()
  .refine(
    (v) =>
      v.bio !== undefined ||
      v.specialties !== undefined ||
      v.experience_years !== undefined ||
      v.profile_url !== undefined ||
      v.hourly_rate_vnd !== undefined,
  );
