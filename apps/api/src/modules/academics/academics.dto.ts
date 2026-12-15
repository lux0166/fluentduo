import { z } from 'zod';
import { httpsPublicUrl, id, pageInput, text, version } from '../../bootstrap/input';
import { isValidIanaTimezone } from '../scheduling/scheduling.policy';
import { ONBOARDING_POLICIES } from './onboarding.policy';

export const ianaTimezoneInput = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(isValidIanaTimezone, { message: 'INVALID_TIMEZONE' });

export const COURSE_CEFR_LEVELS = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const LESSON_DURATION_MINUTES = [25, 30, 45, 50, 60, 90] as const;

export const syllabusItemInput = z
  .object({
    title: text(200),
    description: z
      .union([z.string().trim().max(1000), z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    lessons_count: z.number().int().min(1).max(200).nullable().optional(),
  })
  .strict();

export const certificationItemInput = z
  .object({
    title: text(160),
    issuer: z
      .union([z.string().trim().max(160), z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    year: z.number().int().min(1950).max(2100).nullable().optional(),
  })
  .strict();

function validCefrRange(from: string | null | undefined, to: string | null | undefined): boolean {
  if (!from || !to) return true;
  return (
    COURSE_CEFR_LEVELS.indexOf(from as (typeof COURSE_CEFR_LEVELS)[number]) <=
    COURSE_CEFR_LEVELS.indexOf(to as (typeof COURSE_CEFR_LEVELS)[number])
  );
}

const optionalNullableHttpsUrl = z
  .union([httpsPublicUrl, z.literal('')])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

export const onboardingPolicyInput = z.enum(ONBOARDING_POLICIES);
export const courseInput = z
  .object({
    code: text(40),
    title: text(200),
    package_units: z.number().int().min(1).max(1000),
    price_vnd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    onboarding_policy: onboardingPolicyInput.default('flexible'),
    description: z
      .union([z.string().trim().max(4000), z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    syllabus_json: z.array(syllabusItemInput).max(30).default([]),
    cefr_from: z.enum(COURSE_CEFR_LEVELS).nullable().optional(),
    cefr_to: z.enum(COURSE_CEFR_LEVELS).nullable().optional(),
    lesson_duration_minutes: z
      .number()
      .int()
      .refine((value) => (LESSON_DURATION_MINUTES as readonly number[]).includes(value))
      .default(60),
    credit_validity_days: z.number().int().min(1).max(3650).nullable().optional(),
    is_trial_eligible: z.boolean().default(false),
    is_public: z.boolean().default(true),
    cover_image_url: optionalNullableHttpsUrl,
  })
  .strict()
  .refine((v) => validCefrRange(v.cefr_from, v.cefr_to), {
    path: ['cefr_to'],
  })
  .refine((v) => v.price_vnd > 0 || v.package_units === 1, {
    path: ['package_units'],
  });
export const coursePatch = z
  .object({
    title: text(200).optional(),
    package_units: z.number().int().min(1).max(1000).optional(),
    price_vnd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    onboarding_policy: onboardingPolicyInput.optional(),
    active: z.boolean().optional(),
    description: z
      .union([z.string().trim().max(4000), z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    syllabus_json: z.array(syllabusItemInput).max(30).optional(),
    cefr_from: z.enum(COURSE_CEFR_LEVELS).nullable().optional(),
    cefr_to: z.enum(COURSE_CEFR_LEVELS).nullable().optional(),
    lesson_duration_minutes: z
      .number()
      .int()
      .refine((value) => (LESSON_DURATION_MINUTES as readonly number[]).includes(value))
      .optional(),
    credit_validity_days: z.number().int().min(1).max(3650).nullable().optional(),
    is_trial_eligible: z.boolean().optional(),
    is_public: z.boolean().optional(),
    cover_image_url: optionalNullableHttpsUrl,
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
      v.active !== undefined ||
      v.description !== undefined ||
      v.syllabus_json !== undefined ||
      v.cefr_from !== undefined ||
      v.cefr_to !== undefined ||
      v.lesson_duration_minutes !== undefined ||
      v.credit_validity_days !== undefined ||
      v.is_trial_eligible !== undefined ||
      v.is_public !== undefined ||
      v.cover_image_url !== undefined,
  )
  .refine((v) => validCefrRange(v.cefr_from, v.cefr_to), {
    path: ['cefr_to'],
  })
  .refine(
    (v) =>
      v.price_vnd === undefined ||
      v.package_units === undefined ||
      v.price_vnd > 0 ||
      v.package_units === 1,
    {
      path: ['package_units'],
    },
  );
export const courseQuery = pageInput
  .extend({ status: z.enum(['active', 'inactive']).optional(), q: text(120).optional() })
  .strict();
export const publicCourseQuery = pageInput
  .extend({
    q: text(120).optional(),
    cefr: z.enum(COURSE_CEFR_LEVELS).optional(),
    is_trial_eligible: z.enum(['true', 'false']).optional(),
  })
  .strict();
export const publicTeacherQuery = pageInput
  .extend({
    specialty: text(120).optional(),
    language: text(32).optional(),
    q: text(120).optional(),
    min_rating: z.coerce.number().min(0).max(5).optional(),
  })
  .strict();
export const teacherQuery = pageInput
  .extend({
    first_purchase: z.literal('true').optional(),
    duration_minutes: z.coerce
      .number()
      .int()
      .refine((value) => (LESSON_DURATION_MINUTES as readonly number[]).includes(value))
      .optional(),
  })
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
export const DAILY_STUDY_MINUTES_OPTIONS = [15, 30, 45, 60, 90, 120] as const;

export const studentPatch = z
  .object({
    display_name: text(120).optional(),
    contact: z
      .string()
      .trim()
      .max(300)
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    target_description: z.string().trim().max(2000).optional(),
    weekly_study_goal_days: z.number().int().min(1).max(7).optional(),
    daily_study_minutes: z
      .union([
        z.literal(15),
        z.literal(30),
        z.literal(45),
        z.literal(60),
        z.literal(90),
        z.literal(120),
      ])
      .optional(),
    study_purposes: z
      .array(z.string().trim().min(1).max(80))
      .max(10)
      .transform((purposes) => [...new Set(purposes)])
      .optional(),
    evening_reminder_enabled: z.boolean().optional(),
    cefr_target: z.enum(CEFR_LEVELS).nullable().optional(),
    target_deadline: z.iso.date().nullable().optional(),
    preferred_skills: z
      .array(z.enum(STUDY_SKILLS))
      .max(5)
      .transform((skills) => [...new Set(skills)])
      .optional(),
    timezone: ianaTimezoneInput.optional(),
    version,
  })
  .strict()
  .refine(
    (v) =>
      v.display_name !== undefined ||
      v.contact !== undefined ||
      v.target_description !== undefined ||
      v.weekly_study_goal_days !== undefined ||
      v.daily_study_minutes !== undefined ||
      v.study_purposes !== undefined ||
      v.evening_reminder_enabled !== undefined ||
      v.cefr_target !== undefined ||
      v.target_deadline !== undefined ||
      v.preferred_skills !== undefined ||
      v.timezone !== undefined,
  );
export const teacherProfilePatch = z
  .object({
    default_meeting_url: z
      .union([z.url().max(2048), z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    timezone: ianaTimezoneInput.optional(),
    buffer_minutes: z.number().int().min(0).max(30).optional(),
    max_lessons_per_day: z.number().int().min(1).max(20).nullable().optional(),
    bio: z.string().trim().max(2000).optional(),
    headline: z
      .union([z.string().trim().max(200), z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    specialties: z.string().trim().max(500).optional(),
    experience_years: z.number().int().min(0).max(60).optional(),
    languages: z
      .array(text(32))
      .min(1)
      .max(10)
      .transform((items) => [...new Set(items)])
      .optional(),
    intro_video_url: optionalNullableHttpsUrl,
    certifications: z.array(certificationItemInput).max(20).optional(),
    is_listed_publicly: z.boolean().optional(),
    version,
  })
  .strict()
  .refine(
    (v) =>
      v.default_meeting_url !== undefined ||
      v.timezone !== undefined ||
      v.buffer_minutes !== undefined ||
      v.max_lessons_per_day !== undefined ||
      v.bio !== undefined ||
      v.headline !== undefined ||
      v.specialties !== undefined ||
      v.experience_years !== undefined ||
      v.languages !== undefined ||
      v.intro_video_url !== undefined ||
      v.certifications !== undefined ||
      v.is_listed_publicly !== undefined,
  );

export const adminTeacherProfileApprovalInput = z
  .object({
    decision: z.enum(['approve', 'reject']),
    reason: z
      .union([z.string().trim().max(1000), z.literal('')])
      .transform((value) => (value === '' ? undefined : value))
      .optional(),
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
