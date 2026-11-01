import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { containsPattern } from '../../shared/database/search';
import type { Actor } from '../../shared/authorization/actor';
import { isAdmin } from '../../shared/authorization/actor';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { ENROLLMENT_COLUMNS, enrollmentFor } from './academics.public';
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
    const scope = input.q
      ? JSON.stringify(['courses-search', input.status ?? null, input.q])
      : `courses:${input.status ?? ''}`;
    const cursor = this.pages.read(input.cursor, scope);
    const rows = (
      await this.db.query<Course>(
        `SELECT ${COURSE_COLUMNS.replace('created_at', `to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`)} FROM courses WHERE ($1::boolean IS NULL OR active=$1) AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid)) AND ($5::text IS NULL OR code ILIKE $5 OR title ILIKE $5) ORDER BY created_at DESC,id DESC LIMIT $4`,
        [
          input.status ? input.status === 'active' : null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          input.limit + 1,
          containsPattern(input.q),
        ],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }
  async createEnrollment(
    tx: SqlClient,
    actor: Actor,
    input: z.infer<typeof enrollmentInput>,
  ): Promise<Enrollment> {
    const eligible = await tx.query(
      `SELECT p.user_id FROM teacher_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1 AND u.status='active'`,
      [input.mentor_id],
    );
    const student = await tx.query(
      `SELECT p.user_id FROM student_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1 AND u.status='active'`,
      [input.student_id],
    );
    if (!eligible.rowCount || !student.rowCount) throw new AppError(404, 'NOT_FOUND');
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
    const scope = input.q
      ? JSON.stringify([
          'enrollments-search',
          actor.id,
          input.student_id ?? null,
          input.status ?? null,
          input.q,
        ])
      : `enrollments:${actor.id}:${input.student_id ?? ''}:${input.status ?? ''}`;
    const c = this.pages.read(input.cursor, scope);
    const rows = (
      await this.db.query<
        Enrollment & { student_display_name: string; mentor_display_name: string }
      >(
        `SELECT ${ENROLLMENT_COLUMNS.split(',')
          .map((column) =>
            column === 'created_at'
              ? `to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`
              : `e.${column}`,
          )
          .join(
            ',',
          )},student.display_name AS student_display_name,mentor.display_name AS mentor_display_name FROM enrollments e JOIN users student ON student.id=e.student_id JOIN users mentor ON mentor.id=e.mentor_id WHERE ($1 OR (e.student_id=$2 AND $3) OR (e.mentor_id=$2 AND $4)) AND ($5::uuid IS NULL OR e.student_id=$5) AND ($6::text IS NULL OR e.status=$6) AND ($7::timestamptz IS NULL OR (e.created_at,e.id)<($7::timestamptz,$8::uuid))
          AND ($10::text IS NULL OR student.display_name ILIKE $10 OR mentor.display_name ILIKE $10 OR e.course_title_snapshot ILIKE $10 OR e.id::text ILIKE $10)
          ORDER BY e.created_at DESC,e.id DESC LIMIT $9`,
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
          containsPattern(input.q),
        ],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }
  async patchEnrollment(
    tx: SqlClient,
    actor: Actor,
    enrollmentId: string,
    input: z.infer<typeof enrollmentPatch>,
  ) {
    const row = await enrollmentFor(tx, actor, enrollmentId, 'read', true);
    checkVersion(row.version, input.version);
    if (input.status === 'closed') {
      const active = await tx.query(
        `SELECT id FROM lessons WHERE enrollment_id=$1 AND status='scheduled' LIMIT 1`,
        [row.id],
      );
      const credit = required(
        (
          await tx.query<{ reserved: number }>(
            `SELECT COALESCE(SUM(reserved_delta),0)::int AS reserved FROM credit_entries WHERE enrollment_id=$1`,
            [row.id],
          )
        ).rows[0],
      );
      if (active.rowCount || credit.reserved !== 0) throw new AppError(409, 'ACTIVE_LESSONS');
    }
    if (input.mentor_id) {
      const mentor = await tx.query(
        `SELECT p.user_id FROM teacher_profiles p JOIN users u ON p.user_id=u.id WHERE p.user_id=$1 AND u.status='active'`,
        [input.mentor_id],
      );
      if (!mentor.rowCount) throw new AppError(404, 'NOT_FOUND');
    }
    const updated = required(
      (
        await tx.query<Enrollment>(
          `UPDATE enrollments SET status=COALESCE($2,status),mentor_id=COALESCE($3,mentor_id),version=version+1 WHERE id=$1 RETURNING ${ENROLLMENT_COLUMNS}`,
          [row.id, input.status ?? null, input.mentor_id ?? null],
        )
      ).rows[0],
    );
    await appendAudit(tx, actor, 'enrollment.updated', 'enrollment', row.id, {
      reason: input.reason,
    });
    return updated;
  }
  async student(sql: SqlClient, actor: Actor, studentId: string, lock = false): Promise<Profile> {
    const allowed =
      isAdmin(actor) ||
      (actor.id === studentId && actor.roles.includes('student')) ||
      (actor.roles.includes('teacher') &&
        (
          await sql.query(
            `SELECT id FROM enrollments WHERE student_id=$1 AND mentor_id=$2 UNION ALL SELECT id FROM lesson_details WHERE student_id=$1 AND teacher_id=$2 LIMIT 1`,
            [studentId, actor.id],
          )
        ).rowCount !== 0);
    if (!allowed) throw new AppError(404, 'NOT_FOUND');
    const row = required(
      (
        await sql.query<Profile>(
          `SELECT p.user_id,u.display_name,p.contact,p.target_description,p.timezone,p.version FROM student_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1${lock ? ' FOR UPDATE OF p' : ''}`,
          [studentId],
        )
      ).rows[0],
    );
    // Substitute teachers only receive the educational projection, never contact details.
    if (!isAdmin(actor) && actor.id !== studentId) row.contact = null;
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
        `SELECT u.id,u.display_name,p.bio,p.timezone,to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at FROM teacher_profiles p JOIN users u ON p.user_id=u.id WHERE u.status='active' AND ($1::timestamptz IS NULL OR (u.created_at,u.id)<($1::timestamptz,$2::uuid)) ORDER BY u.created_at DESC,u.id DESC LIMIT $3`,
        [c?.created_at ?? null, c?.id ?? null, input.limit + 1],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }
}
