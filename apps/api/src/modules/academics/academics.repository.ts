import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { ENROLLMENT_COLUMNS, ONBOARDING_STATUS_SQL } from './academics.public';
import type { Enrollment, OnboardingPolicy } from './academics.public';
import type {
  adminTeacherProfilePatch,
  CEFR_LEVELS,
  certificationItemInput,
  COURSE_CEFR_LEVELS,
  courseInput,
  coursePatch,
  courseQuery,
  enrollmentInput,
  enrollmentPatch,
  enrollmentQuery,
  publicCourseQuery,
  publicTeacherQuery,
  studentPatch,
  STUDY_SKILLS,
  syllabusItemInput,
} from './academics.dto';

export type CefrTarget = (typeof CEFR_LEVELS)[number];
export type CourseCefrLevel = (typeof COURSE_CEFR_LEVELS)[number];
export type StudySkill = (typeof STUDY_SKILLS)[number];
export type SyllabusItem = z.infer<typeof syllabusItemInput>;
export type CertificationItem = z.infer<typeof certificationItemInput>;
export type ProfileReviewStatus = 'approved' | 'pending_review' | 'rejected';

export interface PendingTeacherProfile {
  bio?: string | undefined;
  headline?: string | null | undefined;
  specialties?: string | undefined;
  experience_years?: number | undefined;
  languages?: string[] | undefined;
  intro_video_url?: string | null | undefined;
  certifications?: CertificationItem[] | undefined;
  is_listed_publicly?: boolean | undefined;
}

interface Course {
  id: string;
  code: string;
  title: string;
  description: string | null;
  syllabus_json: SyllabusItem[];
  cefr_from: CourseCefrLevel | null;
  cefr_to: CourseCefrLevel | null;
  package_units: number;
  lesson_duration_minutes: number;
  credit_validity_days: number | null;
  price_vnd: number;
  onboarding_policy: OnboardingPolicy;
  is_trial_eligible: boolean;
  is_public: boolean;
  cover_image_url: string | null;
  active: boolean;
  version: number;
  created_at: Date;
}
export interface PublicCourse {
  id: string;
  code: string;
  title: string;
  description: string | null;
  syllabus_json: SyllabusItem[];
  cefr_from: CourseCefrLevel | null;
  cefr_to: CourseCefrLevel | null;
  package_units: number;
  lesson_duration_minutes: number;
  credit_validity_days: number | null;
  price_vnd: number;
  onboarding_policy: OnboardingPolicy;
  is_trial_eligible: boolean;
  cover_image_url: string | null;
  created_at: Date | string;
}
interface Profile {
  user_id: string;
  display_name: string;
  contact: string | null;
  target_description: string;
  timezone: string;
  weekly_study_goal_days: number;
  daily_study_minutes: number;
  study_purposes: string[];
  evening_reminder_enabled: boolean;
  cefr_target: CefrTarget | null;
  target_deadline: string | null;
  preferred_skills: StudySkill[];
  version: number;
}
export interface TeacherProfile {
  user_id: string;
  display_name: string;
  bio: string;
  headline: string | null;
  specialties: string;
  experience_years: number;
  languages: string[];
  intro_video_url: string | null;
  certifications: CertificationItem[];
  avatar_r2_key: string | null;
  avatar_url: string | null;
  is_listed_publicly: boolean;
  pending_profile_json: PendingTeacherProfile | null;
  profile_review_status: ProfileReviewStatus;
  profile_review_note: string | null;
  avg_rating: number | null;
  review_count: number;
  timezone: string;
  buffer_minutes: number;
  max_lessons_per_day: number | null;
  default_meeting_url: string | null;
  version: number;
}
export interface AdminTeacherProfile extends TeacherProfile {
  profile_url: string | null;
  hourly_rate_vnd: number | null;
}
export interface TeacherListItem {
  id: string;
  display_name: string;
  headline: string | null;
  bio: string;
  specialties: string;
  timezone: string;
  created_at: Date | string;
  avatar_url?: string | null | undefined;
  experience_years?: number | undefined;
  languages?: string[] | undefined;
  certifications?: CertificationItem[] | undefined;
  intro_video_url?: string | null | undefined;
  avg_rating?: number | null | undefined;
  review_count?: number | undefined;
  upcoming_slots_count?: number | undefined;
  next_slot_at?: string | null | undefined;
}
export interface PublicTeacher {
  id: string;
  display_name: string;
  headline: string | null;
  bio: string;
  specialties: string;
  experience_years: number;
  languages: string[];
  certifications: CertificationItem[];
  intro_video_url: string | null;
  avatar_url: string | null;
  timezone: string;
  avg_rating: number | null;
  review_count: number;
  created_at: Date | string;
}
const COURSE_COLUMNS =
  'id,code,title,description,syllabus_json,cefr_from,cefr_to,package_units,lesson_duration_minutes,credit_validity_days,price_vnd,onboarding_policy,is_trial_eligible,is_public,cover_image_url,active,version,created_at';
const PUBLIC_COURSE_COLUMNS =
  'id,code,title,description,syllabus_json,cefr_from,cefr_to,package_units,lesson_duration_minutes,credit_validity_days,price_vnd,onboarding_policy,is_trial_eligible,cover_image_url,created_at';

function publicAvatarUrl(userId: string, avatarKey: string | null): string | null {
  return avatarKey ? `/api/v1/public/teachers/${userId}/avatar` : null;
}

export function normalizeCertifications(raw: unknown): CertificationItem[] {
  if (!Array.isArray(raw)) return [];
  const items: CertificationItem[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const title = entry.trim();
      if (title) items.push({ title, issuer: null, year: null });
      continue;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const title = typeof record.title === 'string' ? record.title.trim() : '';
    if (!title) continue;
    const issuer =
      typeof record.issuer === 'string' && record.issuer.trim() ? record.issuer.trim() : null;
    const year =
      typeof record.year === 'number' && Number.isInteger(record.year) ? record.year : null;
    items.push({ title, issuer, year });
  }
  return items;
}

function mapTeacherProfile<
  T extends Omit<TeacherProfile, 'avatar_url' | 'avg_rating'> & {
    avg_rating: string | number | null;
  },
>(row: T): Omit<T, 'avg_rating'> & { avatar_url: string | null; avg_rating: number | null } {
  const pending =
    row.pending_profile_json && Array.isArray(row.pending_profile_json.certifications)
      ? {
          ...row.pending_profile_json,
          certifications: normalizeCertifications(row.pending_profile_json.certifications),
        }
      : row.pending_profile_json;
  return {
    ...row,
    languages: Array.isArray(row.languages) ? row.languages : ['vi', 'en'],
    certifications: normalizeCertifications(row.certifications),
    pending_profile_json: pending,
    avatar_url: publicAvatarUrl(row.user_id, row.avatar_r2_key),
    avg_rating: row.avg_rating === null ? null : Number(row.avg_rating),
  };
}

@Injectable()
export class AcademicsRepository {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
  ) {}
  async course(sql: SqlClient, courseId: string, lock = false): Promise<Course> {
    return required(
      (
        await sql.query<Course>(
          `SELECT ${COURSE_COLUMNS} FROM courses WHERE id=$1${lock ? ' FOR UPDATE' : ''}`,
          [courseId],
        )
      ).rows[0],
    );
  }
  async createCourse(
    tx: SqlClient,
    actor: Actor,
    input: z.input<typeof courseInput>,
  ): Promise<Course> {
    const row = required(
      (
        await tx.query<Course>(
          `INSERT INTO courses(
             id,code,title,description,syllabus_json,cefr_from,cefr_to,
             package_units,lesson_duration_minutes,credit_validity_days,
             price_vnd,onboarding_policy,is_trial_eligible,is_public,cover_image_url
           ) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           RETURNING ${COURSE_COLUMNS}`,
          [
            randomUUID(),
            input.code,
            input.title,
            input.description ?? null,
            JSON.stringify(input.syllabus_json ?? []),
            input.cefr_from ?? null,
            input.cefr_to ?? null,
            input.package_units,
            input.lesson_duration_minutes ?? 60,
            input.credit_validity_days ?? null,
            input.price_vnd,
            input.onboarding_policy ?? 'flexible',
            input.is_trial_eligible ?? false,
            input.is_public ?? true,
            input.cover_image_url ?? null,
          ],
        )
      ).rows[0],
    );
    await appendAudit(tx, actor, 'course.created', 'course', row.id);
    return row;
  }
  async updateCourse(
    tx: SqlClient,
    courseId: string,
    input: z.infer<typeof coursePatch>,
  ): Promise<Course> {
    return required(
      (
        await tx.query<Course>(
          `UPDATE courses
           SET title=COALESCE($2,title),
               package_units=COALESCE($3,package_units),
               price_vnd=COALESCE($4,price_vnd),
               onboarding_policy=COALESCE($5,onboarding_policy),
               active=COALESCE($6,active),
               description=CASE WHEN $7 THEN $8 ELSE description END,
               syllabus_json=COALESCE($9::jsonb,syllabus_json),
               cefr_from=CASE WHEN $10 THEN $11 ELSE cefr_from END,
               cefr_to=CASE WHEN $12 THEN $13 ELSE cefr_to END,
               lesson_duration_minutes=COALESCE($14,lesson_duration_minutes),
               credit_validity_days=CASE WHEN $15 THEN $16::integer ELSE credit_validity_days END,
               is_trial_eligible=COALESCE($17,is_trial_eligible),
               is_public=COALESCE($18,is_public),
               cover_image_url=CASE WHEN $19 THEN $20 ELSE cover_image_url END,
               version=version+1
           WHERE id=$1
           RETURNING ${COURSE_COLUMNS}`,
          [
            courseId,
            input.title ?? null,
            input.package_units ?? null,
            input.price_vnd ?? null,
            input.onboarding_policy ?? null,
            input.active ?? null,
            Object.hasOwn(input, 'description'),
            input.description ?? null,
            input.syllabus_json !== undefined ? JSON.stringify(input.syllabus_json) : null,
            Object.hasOwn(input, 'cefr_from'),
            input.cefr_from ?? null,
            Object.hasOwn(input, 'cefr_to'),
            input.cefr_to ?? null,
            input.lesson_duration_minutes ?? null,
            Object.hasOwn(input, 'credit_validity_days'),
            input.credit_validity_days ?? null,
            input.is_trial_eligible ?? null,
            input.is_public ?? null,
            Object.hasOwn(input, 'cover_image_url'),
            input.cover_image_url ?? null,
          ],
        )
      ).rows[0],
    );
  }
  async courses(input: z.infer<typeof courseQuery>) {
    const scope = `courses:${input.status ?? ''}:${input.q ?? ''}`;
    const cursor = this.pages.read(input.cursor, scope);
    const pattern = input.q ? `%${input.q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const rows = (
      await this.db.query<Course>(
        `SELECT ${COURSE_COLUMNS.replace('created_at', `to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`)} FROM courses WHERE ($1::boolean IS NULL OR active=$1) AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid)) AND ($5::text IS NULL OR code ILIKE $5 ESCAPE '\\' OR title ILIKE $5 ESCAPE '\\') ORDER BY created_at DESC,id DESC LIMIT $4`,
        [
          input.status ? input.status === 'active' : null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          input.limit + 1,
          pattern,
        ],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }
  async publicCourses(input: z.infer<typeof publicCourseQuery>) {
    const scope = `public-courses:${input.q ?? ''}:${input.cefr ?? ''}:${input.is_trial_eligible ?? ''}`;
    const cursor = this.pages.read(input.cursor, scope);
    const pattern = input.q ? `%${input.q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const trialOnly =
      input.is_trial_eligible === undefined ? null : input.is_trial_eligible === 'true';
    const rows = (
      await this.db.query<PublicCourse>(
        `SELECT ${PUBLIC_COURSE_COLUMNS.replace('created_at', `to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`)}
         FROM courses
         WHERE active = TRUE
           AND is_public = TRUE
           AND ($1::timestamptz IS NULL OR (created_at, id) < ($1::timestamptz, $2::uuid))
           AND ($4::text IS NULL OR code ILIKE $4 ESCAPE '\\' OR title ILIKE $4 ESCAPE '\\' OR COALESCE(description, '') ILIKE $4 ESCAPE '\\')
           AND ($5::text IS NULL OR cefr_from = $5 OR cefr_to = $5)
           AND ($6::boolean IS NULL OR is_trial_eligible = $6)
         ORDER BY created_at DESC, id DESC
         LIMIT $3`,
        [
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          input.limit + 1,
          pattern,
          input.cefr ?? null,
          trialOnly,
        ],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }
  async publicCourseById(courseId: string): Promise<PublicCourse> {
    return required(
      (
        await this.db.query<PublicCourse>(
          `SELECT ${PUBLIC_COURSE_COLUMNS.replace('created_at', `to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`)}
           FROM courses
           WHERE id = $1 AND active = TRUE AND is_public = TRUE`,
          [courseId],
        )
      ).rows[0],
    );
  }
  async isActiveTeacher(sql: SqlClient, teacherId: string): Promise<boolean> {
    const teacher = await sql.query(
      `SELECT p.user_id FROM teacher_profiles p JOIN users u ON p.user_id=u.id WHERE p.user_id=$1 AND u.status='active' AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher')`,
      [teacherId],
    );
    return teacher.rowCount === 1;
  }
  private async enrollmentById(sql: SqlClient, enrollmentId: string): Promise<Enrollment> {
    return required(
      (
        await sql.query<Enrollment>(
          `SELECT ${ENROLLMENT_COLUMNS}, (${ONBOARDING_STATUS_SQL}) AS onboarding_status FROM enrollments e WHERE e.id=$1`,
          [enrollmentId],
        )
      ).rows[0],
    );
  }
  async creditsAvailable(sql: SqlClient, enrollmentId: string): Promise<number> {
    const row = (
      await sql.query<{ credits_available: number }>(
        'SELECT COALESCE(SUM(available_delta),0)::int AS credits_available FROM credit_entries WHERE enrollment_id=$1',
        [enrollmentId],
      )
    ).rows[0];
    return row?.credits_available ?? 0;
  }
  async createEnrollment(
    tx: SqlClient,
    actor: Actor,
    input: z.infer<typeof enrollmentInput>,
    approvingRequestId?: string,
  ): Promise<Enrollment> {
    if (input.student_id === input.mentor_id) throw new AppError(422, 'SELF_MENTORING_NOT_ALLOWED');
    if (!(await this.isActiveTeacher(tx, input.mentor_id))) throw new AppError(404, 'NOT_FOUND');
    const student = await tx.query(
      `SELECT p.user_id FROM student_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1 AND u.status='active' AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='student') FOR UPDATE OF p`,
      [input.student_id],
    );
    if (!student.rowCount) throw new AppError(404, 'NOT_FOUND');
    const openRequest = await tx.query(
      `SELECT 1 FROM enrollment_requests r LEFT JOIN enrollments e ON e.id=r.enrollment_id
       WHERE r.student_id=$1 AND r.course_id=$2 AND r.id IS DISTINCT FROM $3::uuid
         AND (r.status IN ('pending','needs_change') OR e.status IN ('active','paused'))
       LIMIT 1`,
      [input.student_id, input.course_id, approvingRequestId ?? null],
    );
    if (openRequest.rowCount) throw new AppError(409, 'ENROLLMENT_REQUEST_EXISTS');
    const course = required(
      (
        await tx.query<Course>(
          `SELECT ${COURSE_COLUMNS} FROM courses WHERE id=$1 AND active=TRUE FOR SHARE`,
          [input.course_id],
        )
      ).rows[0],
    );
    const id = randomUUID();
    const policy = input.onboarding_policy ?? course.onboarding_policy;
    await tx.query(
      `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd,onboarding_policy_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        id,
        input.student_id,
        input.mentor_id,
        input.course_id,
        course.title,
        course.package_units,
        course.price_vnd,
        policy,
      ],
    );
    const row = await this.enrollmentById(tx, id);
    await appendAudit(tx, actor, 'enrollment.created', 'enrollment', row.id);
    return row;
  }
  async enrollments(actor: Actor, input: z.infer<typeof enrollmentQuery>) {
    const scope =
      `enrollments:${actor.id}:${actor.roles.join(',')}:${input.student_id ?? ''}:${input.status ?? ''}:low=${input.low_credits === true ? '1' : '0'}` +
      (input.q ? ':' + input.q : '');
    const c = this.pages.read(input.cursor, scope);
    const pattern = input.q ? `%${input.q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const rows = (
      await this.db.query<
        Enrollment & {
          student_display_name: string;
          mentor_display_name: string;
          credits_available: number;
        }
      >(
        `SELECT ${ENROLLMENT_COLUMNS.replace('e.created_at', `to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`)},
           (${ONBOARDING_STATUS_SQL}) AS onboarding_status,
           u.display_name AS student_display_name,
           m.display_name AS mentor_display_name,
           COALESCE((SELECT SUM(ce.available_delta)::int FROM credit_entries ce WHERE ce.enrollment_id=e.id),0) AS credits_available
         FROM enrollments e JOIN users u ON u.id=e.student_id JOIN users m ON m.id=e.mentor_id
         WHERE ($1 OR (e.student_id=$2 AND $3) OR (e.mentor_id=$2 AND e.student_id<>$2 AND $4))
           AND ($5::uuid IS NULL OR e.student_id=$5) AND ($6::text IS NULL OR e.status=$6)
           AND ($7::timestamptz IS NULL OR (e.created_at,e.id)<($7::timestamptz,$8::uuid))
           AND ($10::text IS NULL OR strpos(lower(u.display_name),lower($10))>0 OR strpos(e.id::text,lower($10))>0 OR e.course_title_snapshot ILIKE $12 ESCAPE '\\')
           AND (
             NOT $11::boolean
             OR (
               COALESCE((SELECT SUM(ce.available_delta)::int FROM credit_entries ce WHERE ce.enrollment_id=e.id),0) <= 2
               AND NOT (
                 e.agreed_price_vnd = 0
                 AND e.package_units_snapshot <= 1
                 AND COALESCE((SELECT SUM(ce.consumed_delta)::int FROM credit_entries ce WHERE ce.enrollment_id=e.id),0) < 1
               )
             )
           )
         ORDER BY e.created_at DESC,e.id DESC LIMIT $9`,
        [
          isAdminWithAnyPermission(
            actor,
            'academics.view',
            'academics.manage',
            'billing.view',
            'billing.manage',
            'billing.refunds.approve',
            'scheduling.view',
            'scheduling.manage',
          ),
          actor.id,
          actor.roles.includes('student'),
          actor.roles.includes('teacher'),
          input.student_id ?? null,
          input.status ?? null,
          c?.created_at ?? null,
          c?.id ?? null,
          input.limit + 1,
          input.q ?? null,
          input.low_credits === true,
          pattern,
        ],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }
  async hasOutstandingLessons(sql: SqlClient, enrollmentId: string): Promise<boolean> {
    const row = required(
      (
        await sql.query<{ outstanding: boolean }>(
          `SELECT EXISTS(SELECT 1 FROM lessons WHERE enrollment_id=$1 AND status='scheduled')
           OR (SELECT COALESCE(SUM(reserved_delta),0) FROM credit_entries WHERE enrollment_id=$1) <> 0 AS outstanding`,
          [enrollmentId],
        )
      ).rows[0],
    );
    return row.outstanding;
  }
  async updateEnrollment(
    tx: SqlClient,
    enrollmentId: string,
    input: z.infer<typeof enrollmentPatch>,
  ) {
    await tx.query(
      `UPDATE enrollments SET status=COALESCE($2,status),mentor_id=COALESCE($3,mentor_id),onboarding_policy_snapshot=COALESCE($4,onboarding_policy_snapshot),version=version+1 WHERE id=$1`,
      [
        enrollmentId,
        input.status ?? null,
        input.mentor_id ?? null,
        input.onboarding_policy ?? null,
      ],
    );
    return this.enrollmentById(tx, enrollmentId);
  }
  async student(sql: SqlClient, actor: Actor, studentId: string, lock = false): Promise<Profile> {
    const owner = actor.id === studentId && actor.roles.includes('student');
    const canAdminRead = isAdminWithAnyPermission(
      actor,
      'academics.view',
      'academics.manage',
      'billing.view',
      'billing.manage',
      'billing.refunds.approve',
      'scheduling.view',
      'scheduling.manage',
    );
    let allowed = canAdminRead || owner;
    let mentor = false;
    let activeSubstitute = false;
    if (!allowed && actor.roles.includes('teacher')) {
      const relationship = (
        await sql.query<{ mentor: boolean; active_substitute?: boolean }>(
          `SELECT TRUE AS mentor, TRUE AS active_substitute FROM enrollments WHERE student_id=$1 AND mentor_id=$2
         UNION ALL SELECT FALSE AS mentor, (status = 'scheduled') AS active_substitute FROM lesson_details WHERE student_id=$1 AND teacher_id=$2
         ORDER BY mentor DESC, active_substitute DESC LIMIT 1`,
          [studentId, actor.id],
        )
      ).rows[0];
      allowed = Boolean(relationship);
      mentor = relationship?.mentor ?? false;
      activeSubstitute = relationship?.active_substitute ?? false;
    }
    if (!allowed) throw new AppError(404, 'NOT_FOUND');
    const row = required(
      (
        await sql.query<Profile>(
          `SELECT p.user_id,u.display_name,p.contact,p.target_description,p.timezone,p.weekly_study_goal_days,p.daily_study_minutes,p.study_purposes,p.evening_reminder_enabled,p.cefr_target,to_char(p.target_deadline,'YYYY-MM-DD') AS target_deadline,p.preferred_skills,p.version FROM student_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1${lock ? ' FOR UPDATE OF p' : ''}`,
          [studentId],
        )
      ).rows[0],
    );
    row.daily_study_minutes = row.daily_study_minutes ?? 30;
    row.study_purposes = Array.isArray(row.study_purposes) ? row.study_purposes : [];
    row.evening_reminder_enabled = Boolean(row.evening_reminder_enabled ?? false);
    // Always strip private contact PII for teachers; preserve learning goals/CEFR/skills for mentors and active substitute teachers.
    if (!canAdminRead && !owner) {
      row.contact = null;
      row.evening_reminder_enabled = false;
      if (!mentor && !activeSubstitute) {
        row.target_description = '';
        row.cefr_target = null;
        row.target_deadline = null;
        row.preferred_skills = [];
        row.study_purposes = [];
      }
    }
    return row;
  }
  async patchStudent(
    tx: SqlClient,
    actor: Actor,
    studentId: string,
    input: z.infer<typeof studentPatch>,
  ) {
    if (
      !isAdminWithPermission(actor, 'academics.manage') &&
      !(actor.roles.includes('student') && actor.id === studentId)
    )
      throw new AppError(404, 'NOT_FOUND');
    const row = await this.student(tx, actor, studentId, true);
    checkVersion(row.version, input.version);

    const displayNameChanged =
      input.display_name !== undefined && input.display_name !== row.display_name;
    if (displayNameChanged && input.display_name !== undefined) {
      if (!isAdminWithPermission(actor, 'academics.manage')) {
        const recentEdits =
          (
            await tx.query<{ count: number }>(
              `SELECT COUNT(*)::int AS count
             FROM audit_events
             WHERE entity_type = 'student'
               AND entity_id = $1
               AND action = 'student.display_name_updated'
               AND created_at >= (CURRENT_TIMESTAMP - INTERVAL '30 days')`,
              [studentId],
            )
          ).rows[0]?.count ?? 0;
        if (recentEdits >= 2) {
          throw new AppError(409, 'DISPLAY_NAME_CHANGE_LIMIT_REACHED');
        }
      }
      await tx.query('UPDATE users SET display_name = $2, version = version + 1 WHERE id = $1', [
        studentId,
        input.display_name,
      ]);
      await appendAudit(tx, actor, 'student.display_name_updated', 'student', studentId, {
        previous_length: row.display_name.length,
        next_length: input.display_name.length,
      });
    }

    await tx.query(
      `UPDATE student_profiles
       SET contact=CASE WHEN $2 THEN $3 ELSE contact END,
           target_description=COALESCE($4,target_description),
           weekly_study_goal_days=COALESCE($5,weekly_study_goal_days),
           cefr_target=CASE WHEN $6 THEN $7 ELSE cefr_target END,
           target_deadline=CASE WHEN $8 THEN $9::date ELSE target_deadline END,
           preferred_skills=COALESCE($10,preferred_skills),
           timezone=COALESCE($11,timezone),
           daily_study_minutes=COALESCE($12,daily_study_minutes),
           study_purposes=COALESCE($13,study_purposes),
           evening_reminder_enabled=COALESCE($14,evening_reminder_enabled),
           version=version+1
       WHERE user_id=$1`,
      [
        studentId,
        Object.hasOwn(input, 'contact'),
        input.contact ?? null,
        input.target_description ?? null,
        input.weekly_study_goal_days ?? null,
        Object.hasOwn(input, 'cefr_target'),
        input.cefr_target ?? null,
        Object.hasOwn(input, 'target_deadline'),
        input.target_deadline ?? null,
        input.preferred_skills ?? null,
        input.timezone ?? null,
        input.daily_study_minutes ?? null,
        input.study_purposes ?? null,
        input.evening_reminder_enabled ?? null,
      ],
    );
    await appendAudit(tx, actor, 'student.profile_updated', 'student', studentId);
    return this.student(tx, actor, studentId);
  }
  async teacherProfile(sql: SqlClient, teacherId: string, lock = false): Promise<TeacherProfile> {
    const row = required(
      (
        await sql.query<
          Omit<TeacherProfile, 'avatar_url' | 'avg_rating'> & { avg_rating: string | number | null }
        >(
          `SELECT p.user_id,u.display_name,p.bio,p.headline,p.specialties,p.experience_years,
                  p.languages,p.intro_video_url,p.certifications,p.avatar_r2_key,
                  p.is_listed_publicly,p.pending_profile_json,p.profile_review_status,
                  p.profile_review_note,p.avg_rating,p.review_count,
                  p.timezone,p.buffer_minutes,p.max_lessons_per_day,p.default_meeting_url,p.version
           FROM teacher_profiles p
           JOIN users u ON u.id=p.user_id
           WHERE p.user_id=$1
             AND u.status='active'
             AND NOT u.must_change_password
             AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher')${lock ? ' FOR UPDATE OF p' : ''}`,
          [teacherId],
        )
      ).rows[0],
    );
    return mapTeacherProfile(row);
  }
  async updateTeacherProfile(
    tx: SqlClient,
    teacherId: string,
    input: {
      hasDefaultMeetingUrl: boolean;
      defaultMeetingUrl: string | null;
      timezone?: string | undefined;
      bufferMinutes?: number | undefined;
      hasMaxLessonsPerDay?: boolean | undefined;
      maxLessonsPerDay?: number | null | undefined;
      hasPendingUpdate: boolean;
      pendingProfile: PendingTeacherProfile | null;
    },
  ): Promise<TeacherProfile> {
    await tx.query(
      `UPDATE teacher_profiles
       SET default_meeting_url = CASE WHEN $2 THEN $3 ELSE default_meeting_url END,
           timezone = COALESCE($4, timezone),
           buffer_minutes = COALESCE($5, buffer_minutes),
           max_lessons_per_day = CASE WHEN $6 THEN $7::integer ELSE max_lessons_per_day END,
           pending_profile_json = CASE WHEN $8 THEN $9::jsonb ELSE pending_profile_json END,
           profile_review_status = CASE WHEN $8 THEN 'pending_review' ELSE profile_review_status END,
           profile_review_note = CASE WHEN $8 THEN NULL ELSE profile_review_note END,
           version = version + 1
       WHERE user_id = $1`,
      [
        teacherId,
        input.hasDefaultMeetingUrl,
        input.defaultMeetingUrl,
        input.timezone ?? null,
        input.bufferMinutes ?? null,
        Boolean(input.hasMaxLessonsPerDay),
        input.maxLessonsPerDay ?? null,
        input.hasPendingUpdate,
        input.pendingProfile ? JSON.stringify(input.pendingProfile) : null,
      ],
    );
    return this.teacherProfile(tx, teacherId);
  }
  async updateTeacherAvatarKey(
    tx: SqlClient,
    teacherId: string,
    avatarKey: string,
  ): Promise<TeacherProfile> {
    await tx.query(
      `UPDATE teacher_profiles SET avatar_r2_key=$2, version=version+1 WHERE user_id=$1`,
      [teacherId, avatarKey],
    );
    return this.teacherProfile(tx, teacherId);
  }
  async teacherAvatarKey(
    sql: SqlClient,
    teacherId: string,
    options: { requirePublic: boolean },
  ): Promise<string> {
    const row = required(
      (
        await sql.query<{ avatar_r2_key: string | null }>(
          `SELECT p.avatar_r2_key
           FROM teacher_profiles p
           JOIN users u ON u.id = p.user_id
           WHERE p.user_id = $1
             AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'teacher')
             AND (NOT $2::boolean OR (u.status = 'active' AND p.is_listed_publicly = TRUE))`,
          [teacherId, options.requirePublic],
        )
      ).rows[0],
    );
    if (!row.avatar_r2_key) throw new AppError(404, 'NOT_FOUND');
    return row.avatar_r2_key;
  }
  async teacherPayoutAccount(
    sql: SqlClient,
    teacherId: string,
    lock = false,
  ): Promise<{
    user_id: string;
    bank_bin: string | null;
    bank_name: string | null;
    bank_account_number: string | null;
    bank_account_holder: string | null;
    version: number;
  }> {
    return required(
      (
        await sql.query<{
          user_id: string;
          bank_bin: string | null;
          bank_name: string | null;
          bank_account_number: string | null;
          bank_account_holder: string | null;
          version: number;
        }>(
          `SELECT p.user_id,p.bank_bin,p.bank_name,p.bank_account_number,p.bank_account_holder,p.version
           FROM teacher_profiles p
           JOIN users u ON u.id=p.user_id
           WHERE p.user_id=$1
             AND u.status='active'
             AND NOT u.must_change_password
             AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher')${lock ? ' FOR UPDATE OF p' : ''}`,
          [teacherId],
        )
      ).rows[0],
    );
  }
  async updateTeacherPayoutAccount(
    tx: SqlClient,
    teacherId: string,
    input: {
      bank_bin?: string | null | undefined;
      bank_name: string;
      bank_account_number: string;
      bank_account_holder: string;
    },
  ) {
    await tx.query(
      `UPDATE teacher_profiles
       SET bank_bin=CASE WHEN $2 THEN $3 ELSE bank_bin END,
           bank_name=$4,
           bank_account_number=$5,
           bank_account_holder=$6,
           version=version+1
       WHERE user_id=$1`,
      [
        teacherId,
        Object.hasOwn(input, 'bank_bin'),
        input.bank_bin ?? null,
        input.bank_name,
        input.bank_account_number,
        input.bank_account_holder,
      ],
    );
    return this.teacherPayoutAccount(tx, teacherId);
  }
  async adminTeacherProfile(
    sql: SqlClient,
    teacherId: string,
    lock = false,
  ): Promise<AdminTeacherProfile> {
    const row = required(
      (
        await sql.query<
          Omit<AdminTeacherProfile, 'avatar_url' | 'avg_rating'> & {
            avg_rating: string | number | null;
          }
        >(
          `SELECT p.user_id,u.display_name,p.bio,p.headline,p.specialties,p.experience_years,p.profile_url,
                  CASE WHEN p.hourly_rate_vnd IS NULL THEN NULL ELSE p.hourly_rate_vnd::bigint END AS hourly_rate_vnd,
                  p.languages,p.intro_video_url,p.certifications,p.avatar_r2_key,
                  p.is_listed_publicly,p.pending_profile_json,p.profile_review_status,
                  p.profile_review_note,p.avg_rating,p.review_count,
                  p.timezone,p.buffer_minutes,p.max_lessons_per_day,p.default_meeting_url,p.version
           FROM teacher_profiles p
           JOIN users u ON u.id=p.user_id
           WHERE p.user_id=$1
             AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher')${lock ? ' FOR UPDATE OF p' : ''}`,
          [teacherId],
        )
      ).rows[0],
    );
    return {
      ...mapTeacherProfile(row),
      hourly_rate_vnd: row.hourly_rate_vnd === null ? null : Number(row.hourly_rate_vnd),
    };
  }
  async updateAdminTeacherProfile(
    tx: SqlClient,
    teacherId: string,
    input: z.infer<typeof adminTeacherProfilePatch>,
  ): Promise<AdminTeacherProfile> {
    await tx.query(
      `UPDATE teacher_profiles
       SET bio=COALESCE($2,bio),
           specialties=COALESCE($3,specialties),
           experience_years=COALESCE($4,experience_years),
           profile_url=CASE WHEN $5 THEN $6 ELSE profile_url END,
           hourly_rate_vnd=CASE WHEN $7 THEN $8::bigint ELSE hourly_rate_vnd END,
           version=version+1
       WHERE user_id=$1`,
      [
        teacherId,
        input.bio ?? null,
        input.specialties ?? null,
        input.experience_years ?? null,
        Object.hasOwn(input, 'profile_url'),
        input.profile_url ?? null,
        Object.hasOwn(input, 'hourly_rate_vnd'),
        input.hourly_rate_vnd ?? null,
      ],
    );
    return this.adminTeacherProfile(tx, teacherId);
  }
  async resolveTeacherProfileReview(
    tx: SqlClient,
    teacherId: string,
    input: {
      decision: 'approve' | 'reject';
      reason?: string | undefined;
      pending: PendingTeacherProfile;
    },
  ): Promise<AdminTeacherProfile> {
    if (input.decision === 'approve') {
      const p = input.pending;
      await tx.query(
        `UPDATE teacher_profiles
         SET bio = COALESCE($2, bio),
             headline = CASE WHEN $3 THEN $4 ELSE headline END,
             specialties = COALESCE($5, specialties),
             experience_years = COALESCE($6, experience_years),
             languages = COALESCE($7::jsonb, languages),
             intro_video_url = CASE WHEN $8 THEN $9 ELSE intro_video_url END,
             certifications = COALESCE($10::jsonb, certifications),
             is_listed_publicly = COALESCE($11, is_listed_publicly),
             pending_profile_json = NULL,
             profile_review_status = 'approved',
             profile_review_note = $12,
             version = version + 1
         WHERE user_id = $1`,
        [
          teacherId,
          p.bio ?? null,
          Object.hasOwn(p, 'headline'),
          p.headline ?? null,
          p.specialties ?? null,
          p.experience_years ?? null,
          p.languages !== undefined ? JSON.stringify(p.languages) : null,
          Object.hasOwn(p, 'intro_video_url'),
          p.intro_video_url ?? null,
          p.certifications !== undefined ? JSON.stringify(p.certifications) : null,
          p.is_listed_publicly ?? null,
          input.reason ?? null,
        ],
      );
    } else {
      await tx.query(
        `UPDATE teacher_profiles
         SET profile_review_status = 'rejected',
             profile_review_note = $2,
             version = version + 1
         WHERE user_id = $1`,
        [teacherId, input.reason ?? null],
      );
    }
    return this.adminTeacherProfile(tx, teacherId);
  }
  async teachers(input: {
    limit: number;
    cursor?: string | undefined;
    first_purchase?: 'true' | undefined;
    requireDefaultMeetingUrl?: boolean | undefined;
    requireApprovedPublicOrMentor?: boolean | undefined;
    viewerStudentId?: string | null | undefined;
  }) {
    const scope = `${input.first_purchase ? 'teachers:first-purchase' : 'teachers'}:${input.requireApprovedPublicOrMentor ? 'restricted' : 'all'}:${input.viewerStudentId ?? ''}`;
    const c = this.pages.read(input.cursor, scope);
    const requireMeetingRoom = input.requireDefaultMeetingUrl ?? false;
    const requireVisibility = input.requireApprovedPublicOrMentor ?? false;
    const viewerStudentId = input.viewerStudentId ?? null;
    const rows: TeacherListItem[] = (
      await this.db.query<{
        id: string;
        display_name: string;
        headline: string | null;
        bio: string;
        specialties: string;
        timezone: string;
        created_at: Date;
        avatar_r2_key: string | null;
        is_listed_publicly: boolean;
        profile_review_status: ProfileReviewStatus;
        experience_years: number;
        languages: unknown;
        certifications: unknown;
        intro_video_url: string | null;
        avg_rating: string | number | null;
        review_count: number;
      }>(
        `SELECT u.id,u.display_name,p.headline,p.bio,p.specialties,p.timezone,
                p.avatar_r2_key,p.is_listed_publicly,p.profile_review_status,
                p.experience_years,p.languages,p.certifications,p.intro_video_url,p.avg_rating,p.review_count,
                to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
         FROM teacher_profiles p
         JOIN users u ON p.user_id=u.id
         WHERE u.status='active'
           AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher')
           AND ($1::timestamptz IS NULL OR (u.created_at,u.id)<($1::timestamptz,$2::uuid))
           AND (NOT $4::boolean OR p.default_meeting_url IS NOT NULL)
           AND (
             NOT $5::boolean
             OR (
               p.profile_review_status = 'approved'
               AND (
                 p.is_listed_publicly = TRUE
                 OR (
                   $6::uuid IS NOT NULL
                   AND EXISTS (
                     SELECT 1 FROM enrollments e
                     WHERE e.student_id = $6
                       AND e.mentor_id = u.id
                       AND e.status IN ('active', 'paused')
                   )
                 )
               )
             )
           )
         ORDER BY u.created_at DESC,u.id DESC
         LIMIT $3`,
        [
          c?.created_at ?? null,
          c?.id ?? null,
          input.limit + 1,
          requireMeetingRoom,
          requireVisibility,
          viewerStudentId,
        ],
      )
    ).rows.map(
      ({ avatar_r2_key, is_listed_publicly, profile_review_status, avg_rating, ...rest }) => ({
        ...rest,
        languages: Array.isArray(rest.languages) ? (rest.languages as string[]) : ['vi', 'en'],
        certifications: normalizeCertifications(rest.certifications),
        avatar_url:
          is_listed_publicly && profile_review_status === 'approved'
            ? publicAvatarUrl(rest.id, avatar_r2_key)
            : null,
        avg_rating: avg_rating === null ? null : Number(avg_rating),
      }),
    );
    return this.pages.page(rows, input.limit, scope);
  }
  async publicTeachers(input: z.infer<typeof publicTeacherQuery>) {
    const scope = `public-teachers:${input.specialty ?? ''}:${input.language ?? ''}:${input.q ?? ''}:${input.min_rating ?? ''}`;
    const c = this.pages.read(input.cursor, scope);
    const specialtyPattern = input.specialty
      ? `%${input.specialty.replace(/[\\%_]/g, '\\$&')}%`
      : null;
    const qPattern = input.q ? `%${input.q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const rows = (
      await this.db.query<
        Omit<PublicTeacher, 'avatar_url' | 'avg_rating'> & {
          avatar_r2_key: string | null;
          avg_rating: string | number | null;
        }
      >(
        `SELECT u.id, u.display_name, p.headline, p.bio, p.specialties, p.experience_years,
                p.languages, p.certifications, p.intro_video_url, p.avatar_r2_key,
                p.timezone, p.avg_rating, p.review_count,
                to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
         FROM teacher_profiles p
         JOIN users u ON p.user_id = u.id
         WHERE u.status = 'active'
           AND p.profile_review_status = 'approved'
           AND p.is_listed_publicly = TRUE
           AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'teacher')
           AND ($1::timestamptz IS NULL OR (u.created_at, u.id) < ($1::timestamptz, $2::uuid))
           AND ($4::text IS NULL OR p.specialties ILIKE $4 ESCAPE '\\')
           AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p.languages) lang WHERE lower(lang) = lower($5)))
           AND ($6::text IS NULL OR u.display_name ILIKE $6 ESCAPE '\\' OR COALESCE(p.headline, '') ILIKE $6 ESCAPE '\\' OR p.bio ILIKE $6 ESCAPE '\\' OR p.specialties ILIKE $6 ESCAPE '\\')
           AND ($7::numeric IS NULL OR (p.avg_rating IS NOT NULL AND p.avg_rating >= $7::numeric))
         ORDER BY u.created_at DESC, u.id DESC
         LIMIT $3`,
        [
          c?.created_at ?? null,
          c?.id ?? null,
          input.limit + 1,
          specialtyPattern,
          input.language ?? null,
          qPattern,
          input.min_rating ?? null,
        ],
      )
    ).rows.map(({ avatar_r2_key, avg_rating, ...rest }) => ({
      ...rest,
      languages: Array.isArray(rest.languages) ? rest.languages : ['vi', 'en'],
      certifications: normalizeCertifications(rest.certifications),
      avatar_url: publicAvatarUrl(rest.id, avatar_r2_key),
      avg_rating: avg_rating === null ? null : Number(avg_rating),
    }));
    return this.pages.page(rows, input.limit, scope);
  }
  async publicTeacherById(teacherId: string): Promise<PublicTeacher> {
    const row = required(
      (
        await this.db.query<
          Omit<PublicTeacher, 'avatar_url' | 'avg_rating'> & {
            avatar_r2_key: string | null;
            avg_rating: string | number | null;
          }
        >(
          `SELECT u.id, u.display_name, p.headline, p.bio, p.specialties, p.experience_years,
                  p.languages, p.certifications, p.intro_video_url, p.avatar_r2_key,
                  p.timezone, p.avg_rating, p.review_count,
                  to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
           FROM teacher_profiles p
           JOIN users u ON p.user_id = u.id
           WHERE u.id = $1
             AND u.status = 'active'
             AND p.profile_review_status = 'approved'
             AND p.is_listed_publicly = TRUE
             AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'teacher')`,
          [teacherId],
        )
      ).rows[0],
    );
    const { avatar_r2_key, avg_rating, ...rest } = row;
    return {
      ...rest,
      languages: Array.isArray(rest.languages) ? rest.languages : ['vi', 'en'],
      certifications: normalizeCertifications(rest.certifications),
      avatar_url: publicAvatarUrl(rest.id, avatar_r2_key),
      avg_rating: avg_rating === null ? null : Number(avg_rating),
    };
  }
}
