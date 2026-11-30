import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requirePermission, requireRole } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database, type SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { appendAudit } from '../audit/audit.public';
import { AvailabilityRepository } from '../scheduling/availability.repository';
import { AcademicsRepository } from './academics.repository';
import {
  firstPurchaseBooking,
  requireFirstPurchaseSlots,
  requireFirstPurchaseTeacher,
} from './first-purchase.policy';
import type {
  EnrollmentRequest,
  EnrollmentRequestReview,
  EnrollmentSelection,
  EnrollmentSelectionUpdate,
} from './enrollment-requests.dto';

const columns = `r.id,r.student_id,r.course_id,COALESCE(e.mentor_id,r.mentor_id) AS mentor_id,
  u.display_name AS student_name,COALESCE(e.course_title_snapshot,c.title) AS course_name,m.display_name AS mentor_name,
  r.status,r.enrollment_id,r.reason,r.version,
  to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;
const requestFrom = `FROM enrollment_requests r JOIN users u ON u.id=r.student_id
  JOIN courses c ON c.id=r.course_id LEFT JOIN enrollments e ON e.id=r.enrollment_id
  JOIN users m ON m.id=COALESCE(e.mentor_id,r.mentor_id)`;
const studentScope = 'student:enrollment-request';
const queueScope = 'admin:enrollment-requests';

@Injectable()
export class EnrollmentRequestsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(AcademicsRepository) private readonly academics: AcademicsRepository,
    @Inject(AvailabilityRepository) private readonly availability: AvailabilityRepository,
  ) {}

  private async current(sql: SqlClient, studentId: string) {
    return (
      await sql.query<EnrollmentRequest>(
        `SELECT ${columns} ${requestFrom} WHERE r.student_id=$1 AND r.status<>'withdrawn'
       AND (r.enrollment_id IS NULL OR e.status<>'closed')
       ORDER BY (r.status='approved'),r.created_at DESC,r.id DESC LIMIT 1`,
        [studentId],
      )
    ).rows[0];
  }

  private async byId(sql: SqlClient, id: string, lock = false) {
    return required(
      (
        await sql.query<EnrollmentRequest>(
          `SELECT ${columns} ${requestFrom} WHERE r.id=$1${lock ? ' FOR UPDATE OF r' : ''}`,
          [id],
        )
      ).rows[0],
    );
  }

  private async admitted(sql: SqlClient, studentId: string, lock = false) {
    const result = await sql.query(
      `SELECT p.user_id FROM student_profiles p JOIN users u ON u.id=p.user_id
       WHERE p.user_id=$1 AND u.status='active'
         AND EXISTS (SELECT 1 FROM user_roles WHERE user_id=p.user_id AND role='student')
         AND EXISTS (SELECT 1 FROM admission_requests WHERE user_id=p.user_id AND kind='student' AND status='accepted')
       ${lock ? 'FOR UPDATE OF p' : ''}`,
      [studentId],
    );
    return result.rowCount === 1;
  }

  private async hasCurrentEnrollment(sql: SqlClient, studentId: string) {
    return (
      (
        await sql.query(
          `SELECT 1 FROM enrollments WHERE student_id=$1 AND status IN ('active','paused') LIMIT 1`,
          [studentId],
        )
      ).rowCount === 1
    );
  }

  private async availableCourse(sql: SqlClient, courseId: string) {
    return (
      (await sql.query('SELECT 1 FROM courses WHERE id=$1 AND active AND price_vnd>0', [courseId]))
        .rowCount === 1
    );
  }

  private async validateSelection(
    sql: SqlClient,
    studentId: string,
    selection: EnrollmentSelection,
  ) {
    if (studentId === selection.mentor_id) throw new AppError(422, 'SELF_MENTORING_NOT_ALLOWED');
    if (!(await this.availableCourse(sql, selection.course_id)))
      throw new AppError(409, 'ENROLLMENT_COURSE_UNAVAILABLE');
    await requireFirstPurchaseTeacher(
      sql,
      selection.mentor_id,
      false,
      this.config.env.MEETING_LINK_PROVIDER !== 'manual',
    );
    await requireFirstPurchaseSlots(
      sql,
      this.availability,
      studentId,
      selection.mentor_id,
      this.clock.now(),
    );
  }

  private async confirmEnrollment(
    tx: SqlClient,
    actor: Actor,
    id: string,
    studentId: string,
    selection: EnrollmentSelection,
  ) {
    const enrollment = await this.academics.createEnrollment(
      tx,
      actor,
      {
        student_id: studentId,
        course_id: selection.course_id,
        mentor_id: selection.mentor_id,
      },
      id,
    );
    await tx.query(
      `UPDATE enrollment_requests SET status='approved',course_id=$2,mentor_id=$3,reason=NULL,
       enrollment_id=$4,reviewed_by=$5,approved_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=$1`,
      [id, selection.course_id, selection.mentor_id, enrollment.id, actor.id],
    );
  }

  async mine(actor: Actor) {
    requireRole(actor, 'student');
    const request = (await this.current(this.db, actor.id)) ?? null;
    if (request) {
      const purchase = request.enrollment_id
        ? await firstPurchaseBooking(this.db, request.enrollment_id)
        : undefined;
      return { course_id: request.course_id, request, ...(purchase && { paid: purchase.paid }) };
    }
    const courseId = this.config.env.FIRST_PURCHASE_COURSE_ID;
    const offered =
      courseId &&
      (await this.admitted(this.db, actor.id)) &&
      !(await this.hasCurrentEnrollment(this.db, actor.id)) &&
      (await this.availableCourse(this.db, courseId));
    return { course_id: offered ? courseId : null, request: null };
  }

  submit(actor: Actor, input: EnrollmentSelection, key: unknown) {
    requireRole(actor, 'student');
    return this.idem.execute(
      actor,
      `${studentScope}:create`,
      key,
      input,
      async (tx) => {
        if (
          input.course_id !== this.config.env.FIRST_PURCHASE_COURSE_ID ||
          !(await this.admitted(tx, actor.id, true))
        )
          throw new AppError(404, 'NOT_FOUND');
        if (await this.current(tx, actor.id)) throw new AppError(409, 'ENROLLMENT_REQUEST_EXISTS');
        if (await this.hasCurrentEnrollment(tx, actor.id))
          throw new AppError(409, 'ENROLLMENT_EXISTS');
        await this.validateSelection(tx, actor.id, input);
        const requestId = randomUUID();
        await tx.query(
          'INSERT INTO enrollment_requests(id,student_id,course_id,mentor_id) VALUES($1,$2,$3,$4)',
          [requestId, actor.id, input.course_id, input.mentor_id],
        );
        await appendAudit(tx, actor, 'enrollment_request.created', 'enrollment_request', requestId);
        await this.confirmEnrollment(tx, actor, requestId, actor.id, input);
        await appendAudit(
          tx,
          actor,
          'enrollment_request.self_confirmed',
          'enrollment_request',
          requestId,
        );
        return { status: 201, body: await this.byId(tx, requestId) };
      },
      () => requireRole(actor, 'student'),
    );
  }

  update(actor: Actor, id: string, input: EnrollmentSelectionUpdate, key: unknown) {
    requireRole(actor, 'student');
    return this.idem.execute(
      actor,
      `${studentScope}:${id}`,
      key,
      input,
      async (tx) => {
        if (!(await this.admitted(tx, actor.id, true))) throw new AppError(404, 'NOT_FOUND');
        const row = await this.byId(tx, id, true);
        if (row.student_id !== actor.id) throw new AppError(404, 'NOT_FOUND');
        checkVersion(row.version, input.version);
        if (row.status !== 'pending' && row.status !== 'needs_change')
          throw new AppError(409, 'INVALID_STATE');
        if ('action' in input) {
          await tx.query(
            `UPDATE enrollment_requests SET status='withdrawn',reason=NULL,reviewed_by=$2,
             version=version+1 WHERE id=$1`,
            [id, actor.id],
          );
          await appendAudit(tx, actor, 'enrollment_request.withdrawn', 'enrollment_request', id);
          return { status: 200, body: await this.byId(tx, id) };
        }
        if (
          input.course_id !== row.course_id &&
          input.course_id !== this.config.env.FIRST_PURCHASE_COURSE_ID
        )
          throw new AppError(409, 'ENROLLMENT_COURSE_UNAVAILABLE');
        if (await this.hasCurrentEnrollment(tx, actor.id))
          throw new AppError(409, 'ENROLLMENT_EXISTS');
        await this.validateSelection(tx, actor.id, input);
        await this.confirmEnrollment(tx, actor, id, actor.id, input);
        await appendAudit(tx, actor, 'enrollment_request.self_confirmed', 'enrollment_request', id);
        return { status: 200, body: await this.byId(tx, id) };
      },
      () => requireRole(actor, 'student'),
    );
  }

  async pending(actor: Actor, input: { limit: number; cursor?: string | undefined }) {
    requirePermission(actor, 'academics.manage');
    const cursor = this.pages.read(input.cursor, queueScope);
    const result = await this.db.query<EnrollmentRequest>(
      `SELECT ${columns} ${requestFrom} WHERE r.status='pending'
       AND ($1::timestamptz IS NULL OR (r.created_at,r.id)<($1::timestamptz,$2::uuid))
       ORDER BY r.created_at DESC,r.id DESC LIMIT $3`,
      [cursor?.created_at ?? null, cursor?.id ?? null, input.limit + 1],
    );
    return this.pages.page(result.rows, input.limit, queueScope);
  }

  async metrics(actor: Actor) {
    requirePermission(actor, 'academics.manage');
    const result = await this.db.query(
      `WITH cohort AS (
        SELECT r.status, r.created_at, r.approved_at,
          EXISTS (SELECT 1 FROM payment_records p WHERE p.enrollment_id=r.enrollment_id
            AND p.status='confirmed' AND p.credit_units>0) AS paid,
          EXISTS (SELECT 1 FROM lessons l WHERE l.enrollment_id=r.enrollment_id
            AND l.status<>'cancelled') AS booked,
          EXISTS (SELECT 1 FROM lessons l WHERE l.enrollment_id=r.enrollment_id
            AND l.status='completed' AND l.ended_at BETWEEN r.created_at AND r.created_at+INTERVAL '14 days') AS completed_in_time
        FROM enrollment_requests r WHERE r.created_at>=CURRENT_TIMESTAMP-INTERVAL '30 days'
      )
      SELECT
        COUNT(*) FILTER (WHERE status='pending')::int AS pending,
        COUNT(*) FILTER (WHERE status='approved')::int AS approved,
        AVG(EXTRACT(EPOCH FROM (approved_at-created_at))/60)::float8 AS average_approval_minutes,
        COUNT(*) FILTER (WHERE created_at<=CURRENT_TIMESTAMP-INTERVAL '14 days')::int AS mature_requests,
        COUNT(*) FILTER (WHERE created_at<=CURRENT_TIMESTAMP-INTERVAL '14 days'
          AND completed_in_time)::int AS completed_within_14_days,
        COUNT(*) FILTER (WHERE paid)::int AS paid,
        COUNT(*) FILTER (WHERE paid AND NOT booked)::int AS paid_without_booking
      FROM cohort`,
    );
    return required(result.rows[0]);
  }

  review(actor: Actor, id: string, input: EnrollmentRequestReview, key: unknown) {
    requirePermission(actor, 'academics.manage');
    return this.idem.execute(
      actor,
      `${queueScope}:${id}`,
      key,
      input,
      async (tx) => {
        const candidate = await this.byId(tx, id);
        if (!(await this.admitted(tx, candidate.student_id, true)))
          throw new AppError(404, 'NOT_FOUND');
        const row = await this.byId(tx, id, true);
        checkVersion(row.version, input.version);
        if (row.status !== 'pending') throw new AppError(409, 'INVALID_STATE');
        if (input.action === 'needs_change') {
          await tx.query(
            `UPDATE enrollment_requests SET status='needs_change',reason=$2,reviewed_by=$3,
          version=version+1 WHERE id=$1`,
            [id, input.reason, actor.id],
          );
        } else {
          if (await this.hasCurrentEnrollment(tx, row.student_id))
            throw new AppError(409, 'ENROLLMENT_EXISTS');
          await this.validateSelection(tx, row.student_id, row);
          await this.confirmEnrollment(tx, actor, id, row.student_id, row);
        }
        await appendAudit(
          tx,
          actor,
          `enrollment_request.${input.action}`,
          'enrollment_request',
          id,
        );
        return { status: 200, body: await this.byId(tx, id) };
      },
      () => requirePermission(actor, 'academics.manage'),
    );
  }
}
