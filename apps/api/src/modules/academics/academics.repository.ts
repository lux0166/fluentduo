import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { isAdmin } from '../../shared/authorization/actor';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { ENROLLMENT_COLUMNS } from './academics.public';
import type { Enrollment } from './academics.public';
import type {
  courseInput,
  courseQuery,
  enrollmentInput,
  enrollmentPatch,
  enrollmentQuery,
  studentPatch,
} from './academics.dto';

interface Course {
  id: string;
  code: string;
  title: string;
  package_units: number;
  price_vnd: number;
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
  version: number;
}
const COURSE_COLUMNS = 'id,code,title,package_units,price_vnd,active,version,created_at';

@Injectable()
export class AcademicsRepository {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
  ) {}
  async createCourse(
    tx: SqlClient,
    actor: Actor,
    input: z.infer<typeof courseInput>,
  ): Promise<Course> {
    const row = required(
      (
        await tx.query<Course>(
          `INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,$4,$5) RETURNING ${COURSE_COLUMNS}`,
          [randomUUID(), input.code, input.title, input.package_units, input.price_vnd],
        )
      ).rows[0],
    );
    await appendAudit(tx, actor, 'course.created', 'course', row.id);
    return row;
  }
  async courses(input: z.infer<typeof courseQuery>) {
    const scope = `courses:${input.status ?? ''}`;
    const cursor = this.pages.read(input.cursor, scope);
    const rows = (
      await this.db.query<Course>(
        `SELECT ${COURSE_COLUMNS.replace('created_at', `to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`)} FROM courses WHERE ($1::boolean IS NULL OR active=$1) AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid)) ORDER BY created_at DESC,id DESC LIMIT $4`,
        [
          input.status ? input.status === 'active' : null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          input.limit + 1,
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
  async createEnrollment(
    tx: SqlClient,
    actor: Actor,
    input: z.infer<typeof enrollmentInput>,
  ): Promise<Enrollment> {
    if (input.student_id === input.mentor_id) throw new AppError(422, 'SELF_MENTORING_NOT_ALLOWED');
    if (!(await this.isActiveTeacher(tx, input.mentor_id))) throw new AppError(404, 'NOT_FOUND');
    const student = await tx.query(
      `SELECT p.user_id FROM student_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1 AND u.status='active' AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='student')`,
      [input.student_id],
    );
    if (!student.rowCount) throw new AppError(404, 'NOT_FOUND');
    const course = required(
      (
        await tx.query<Course>(
          `SELECT ${COURSE_COLUMNS} FROM courses WHERE id=$1 AND active=TRUE FOR SHARE`,
          [input.course_id],
        )
      ).rows[0],
    );
    const row = required(
      (
        await tx.query<Enrollment>(
          `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${ENROLLMENT_COLUMNS}`,
          [
            randomUUID(),
            input.student_id,
            input.mentor_id,
            input.course_id,
            course.title,
            course.package_units,
            course.price_vnd,
          ],
        )
      ).rows[0],
    );
    await appendAudit(tx, actor, 'enrollment.created', 'enrollment', row.id);
    return row;
  }
  async enrollments(actor: Actor, input: z.infer<typeof enrollmentQuery>) {
    const scope = `enrollments:${actor.id}:${input.student_id ?? ''}:${input.status ?? ''}`;
    const c = this.pages.read(input.cursor, scope);
    const rows = (
      await this.db.query<Enrollment>(
        `SELECT ${ENROLLMENT_COLUMNS.replace('created_at', `to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`)} FROM enrollments WHERE ($1 OR (student_id=$2 AND $3) OR (mentor_id=$2 AND student_id<>$2 AND $4)) AND ($5::uuid IS NULL OR student_id=$5) AND ($6::text IS NULL OR status=$6) AND ($7::timestamptz IS NULL OR (created_at,id)<($7::timestamptz,$8::uuid)) ORDER BY created_at DESC,id DESC LIMIT $9`,
        [
          isAdmin(actor),
          actor.id,
          actor.roles.includes('student'),
          actor.roles.includes('teacher'),
          input.student_id ?? null,
          input.status ?? null,
          c?.created_at ?? null,
          c?.id ?? null,
          input.limit + 1,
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
    return required(
      (
        await tx.query<Enrollment>(
          `UPDATE enrollments SET status=COALESCE($2,status),mentor_id=COALESCE($3,mentor_id),version=version+1 WHERE id=$1 RETURNING ${ENROLLMENT_COLUMNS}`,
          [enrollmentId, input.status ?? null, input.mentor_id ?? null],
        )
      ).rows[0],
    );
  }
  async student(sql: SqlClient, actor: Actor, studentId: string, lock = false): Promise<Profile> {
    const owner = actor.id === studentId && actor.roles.includes('student');
    let allowed = isAdmin(actor) || owner;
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
          `SELECT p.user_id,u.display_name,p.contact,p.target_description,p.timezone,p.version FROM student_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1${lock ? ' FOR UPDATE OF p' : ''}`,
          [studentId],
        )
      ).rows[0],
    );
    // Historical teachers still need identity for their own lessons. Learning targets
    // are available to substitutes through the time-scoped teaching context only.
    if (!isAdmin(actor) && !owner) {
      row.contact = null;
      if (!mentor) row.target_description = '';
    }
    return row;
  }
  async patchStudent(
    tx: SqlClient,
    actor: Actor,
    studentId: string,
    input: z.infer<typeof studentPatch>,
  ) {
    if (!isAdmin(actor) && !(actor.roles.includes('student') && actor.id === studentId))
      throw new AppError(404, 'NOT_FOUND');
    const row = await this.student(tx, actor, studentId, true);
    checkVersion(row.version, input.version);
    await tx.query(
      `UPDATE student_profiles SET contact=CASE WHEN $2 THEN $3 ELSE contact END,target_description=COALESCE($4,target_description),version=version+1 WHERE user_id=$1`,
      [
        studentId,
        Object.hasOwn(input, 'contact'),
        input.contact ?? null,
        input.target_description ?? null,
      ],
    );
    await appendAudit(tx, actor, 'student.profile_updated', 'student', studentId);
    return this.student(tx, actor, studentId);
  }
  async teachers(input: { limit: number; cursor?: string | undefined }) {
    const scope = 'teachers';
    const c = this.pages.read(input.cursor, scope);
    const rows = (
      await this.db.query<{
        id: string;
        display_name: string;
        bio: string;
        timezone: string;
        created_at: Date;
      }>(
        `SELECT u.id,u.display_name,p.bio,p.timezone,to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at FROM teacher_profiles p JOIN users u ON p.user_id=u.id WHERE u.status='active' AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher') AND ($1::timestamptz IS NULL OR (u.created_at,u.id)<($1::timestamptz,$2::uuid)) ORDER BY u.created_at DESC,u.id DESC LIMIT $3`,
        [c?.created_at ?? null, c?.id ?? null, input.limit + 1],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }
}
