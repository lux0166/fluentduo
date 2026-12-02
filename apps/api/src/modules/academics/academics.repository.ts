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
  courseInput,
  coursePatch,
  courseQuery,
  enrollmentInput,
  enrollmentPatch,
  enrollmentQuery,
  studentPatch,
  STUDY_SKILLS,
} from './academics.dto';

export type CefrTarget = (typeof CEFR_LEVELS)[number];
export type StudySkill = (typeof STUDY_SKILLS)[number];

interface Course {
  id: string;
  code: string;
  title: string;
  package_units: number;
  price_vnd: number;
  onboarding_policy: OnboardingPolicy;
  active: boolean;
  version: number;
  created_at: Date;
}
interface Profile {
  user_id: string;
  display_name: string;
  contact: string | null;
  target_description: string;
  timezone: string;
  weekly_study_goal_days: number;
  cefr_target: CefrTarget | null;
  target_deadline: string | null;
  preferred_skills: StudySkill[];
  version: number;
}
export interface TeacherProfile {
  user_id: string;
  display_name: string;
  bio: string;
  timezone: string;
  default_meeting_url: string | null;
  version: number;
}
export interface AdminTeacherProfile extends TeacherProfile {
  specialties: string;
  experience_years: number;
  profile_url: string | null;
  hourly_rate_vnd: number | null;
}
const COURSE_COLUMNS =
  'id,code,title,package_units,price_vnd,onboarding_policy,active,version,created_at';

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
          `INSERT INTO courses(id,code,title,package_units,price_vnd,onboarding_policy) VALUES($1,$2,$3,$4,$5,$6) RETURNING ${COURSE_COLUMNS}`,
          [
            randomUUID(),
            input.code,
            input.title,
            input.package_units,
            input.price_vnd,
            input.onboarding_policy ?? 'flexible',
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
           AND (NOT $11::boolean OR COALESCE((SELECT SUM(ce.available_delta)::int FROM credit_entries ce WHERE ce.enrollment_id=e.id),0) <= 2)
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
    if (!allowed && actor.roles.includes('teacher')) {
      const relationship = (
        await sql.query<{ mentor: boolean }>(
          `SELECT TRUE AS mentor FROM enrollments WHERE student_id=$1 AND mentor_id=$2
         UNION ALL SELECT FALSE AS mentor FROM lesson_details WHERE student_id=$1 AND teacher_id=$2
         ORDER BY mentor DESC LIMIT 1`,
          [studentId, actor.id],
        )
      ).rows[0];
      allowed = Boolean(relationship);
      mentor = relationship?.mentor ?? false;
    }
    if (!allowed) throw new AppError(404, 'NOT_FOUND');
    const row = required(
      (
        await sql.query<Profile>(
          `SELECT p.user_id,u.display_name,p.contact,p.target_description,p.timezone,p.weekly_study_goal_days,p.cefr_target,to_char(p.target_deadline,'YYYY-MM-DD') AS target_deadline,p.preferred_skills,p.version FROM student_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1${lock ? ' FOR UPDATE OF p' : ''}`,
          [studentId],
        )
      ).rows[0],
    );
    // Historical teachers still need identity for their own lessons. Learning targets
    // are available to substitutes through the time-scoped teaching context only.
    if (!canAdminRead && !owner) {
      row.contact = null;
      if (!mentor) {
        row.target_description = '';
        row.cefr_target = null;
        row.target_deadline = null;
        row.preferred_skills = [];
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
    await tx.query(
      `UPDATE student_profiles
       SET contact=CASE WHEN $2 THEN $3 ELSE contact END,
           target_description=COALESCE($4,target_description),
           weekly_study_goal_days=COALESCE($5,weekly_study_goal_days),
           cefr_target=CASE WHEN $6 THEN $7 ELSE cefr_target END,
           target_deadline=CASE WHEN $8 THEN $9::date ELSE target_deadline END,
           preferred_skills=COALESCE($10,preferred_skills),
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
      ],
    );
    await appendAudit(tx, actor, 'student.profile_updated', 'student', studentId);
    return this.student(tx, actor, studentId);
  }
  async teacherProfile(sql: SqlClient, teacherId: string, lock = false): Promise<TeacherProfile> {
    return required(
      (
        await sql.query<TeacherProfile>(
          `SELECT p.user_id,u.display_name,p.bio,p.timezone,p.default_meeting_url,p.version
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
  async updateTeacherDefaultMeetingUrl(
    tx: SqlClient,
    teacherId: string,
    defaultMeetingUrl: string | null,
  ): Promise<TeacherProfile> {
    await tx.query(
      `UPDATE teacher_profiles SET default_meeting_url=$2,version=version+1 WHERE user_id=$1`,
      [teacherId, defaultMeetingUrl],
    );
    return this.teacherProfile(tx, teacherId);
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
        await sql.query<AdminTeacherProfile & { hourly_rate_vnd_raw?: string | number | null }>(
          `SELECT p.user_id,u.display_name,p.bio,p.specialties,p.experience_years,p.profile_url,
                  CASE WHEN p.hourly_rate_vnd IS NULL THEN NULL ELSE p.hourly_rate_vnd::bigint END AS hourly_rate_vnd,
                  p.timezone,p.default_meeting_url,p.version
           FROM teacher_profiles p
           JOIN users u ON u.id=p.user_id
           WHERE p.user_id=$1
             AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher')${lock ? ' FOR UPDATE OF p' : ''}`,
          [teacherId],
        )
      ).rows[0],
    );
    return {
      ...row,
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
  async teachers(input: {
    limit: number;
    cursor?: string | undefined;
    first_purchase?: 'true' | undefined;
    requireDefaultMeetingUrl?: boolean | undefined;
  }) {
    const scope = input.first_purchase ? 'teachers:first-purchase' : 'teachers';
    const c = this.pages.read(input.cursor, scope);
    const requireMeetingRoom = input.requireDefaultMeetingUrl ?? Boolean(input.first_purchase);
    const rows = (
      await this.db.query<{
        id: string;
        display_name: string;
        bio: string;
        timezone: string;
        created_at: Date;
      }>(
        `SELECT u.id,u.display_name,p.bio,p.timezone,to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at FROM teacher_profiles p JOIN users u ON p.user_id=u.id WHERE u.status='active' AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher') AND ($1::timestamptz IS NULL OR (u.created_at,u.id)<($1::timestamptz,$2::uuid)) AND (NOT $4::boolean OR p.default_meeting_url IS NOT NULL) ORDER BY u.created_at DESC,u.id DESC LIMIT $3`,
        [c?.created_at ?? null, c?.id ?? null, input.limit + 1, requireMeetingRoom],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }
}
