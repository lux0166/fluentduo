import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requirePermission, requireRole } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database, type SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { appendAudit } from '../audit/audit.public';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import { AvailabilityRepository } from '../scheduling/availability.repository';
import { BookingService } from '../scheduling/booking.service';
import type { LessonMeetingContext } from '../scheduling/meeting-link.service';
import type { OnboardingPolicy } from './academics.public';
import type { CourseCefrLevel, SyllabusItem } from './academics.repository';
import { AcademicsRepository } from './academics.repository';
import {
  firstPurchaseBooking,
  requireFirstPurchaseSlots,
  requireFirstPurchaseTeacher,
} from './first-purchase.policy';
import type {
  EnrollmentRequest,
  EnrollmentRequestKind,
  EnrollmentRequestReview,
  EnrollmentSelection,
  EnrollmentSelectionUpdate,
  EnrollmentSubmission,
  StudentCatalog,
} from './enrollment-requests.dto';

const columns = `r.id,r.student_id,r.course_id,COALESCE(e.mentor_id,r.mentor_id) AS mentor_id,
  r.request_kind,u.display_name AS student_name,COALESCE(e.course_title_snapshot,c.title) AS course_name,m.display_name AS mentor_name,
  r.status,r.enrollment_id,r.reason,r.version,
  to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;
const requestFrom = `FROM enrollment_requests r JOIN users u ON u.id=r.student_id
  JOIN courses c ON c.id=r.course_id LEFT JOIN enrollments e ON e.id=r.enrollment_id
  JOIN users m ON m.id=COALESCE(e.mentor_id,r.mentor_id)`;
const studentScope = 'student:enrollment-request';
const queueScope = 'admin:enrollment-requests';

interface AvailableCourseRow {
  id: string;
  code: string;
  title: string;
  description: string | null;
  cefr_from: CourseCefrLevel | null;
  cefr_to: CourseCefrLevel | null;
  package_units: number;
  lesson_duration_minutes: number;
  price_vnd: number;
  onboarding_policy: OnboardingPolicy;
  syllabus_json: SyllabusItem[];
  is_trial_eligible: boolean;
  active: boolean;
  version: number;
  created_at: string;
}

export function isCourseTrialEligible(course: {
  is_trial_eligible?: boolean | null;
  price_vnd: number | string;
}): boolean {
  return Boolean(course.is_trial_eligible) || Number(course.price_vnd) === 0;
}

export function complimentaryTrialUnitsForCourse(_course?: {
  package_units?: number;
  price_vnd?: number;
}): 1 {
  void _course;
  return 1;
}

export const PCE_STAGE2_TRIGGER = Symbol('PCE_STAGE2_TRIGGER');

export interface Stage2ModuleTrigger {
  hasTrialFramework?(studentId: string, excludeEnrollmentId: string): Promise<boolean>;
  adoptTrialFramework?(
    enrollmentId: string,
    studentId: string,
  ): Promise<{ transferred: boolean; hasModules: boolean }>;
  triggerStage2Module1(enrollmentId: string, studentId: string): Promise<unknown>;
  triggerStage2ThenStage3?(
    enrollmentId: string,
    studentId: string,
    bookedLessonId: string,
  ): Promise<unknown>;
}

@Injectable()
export class EnrollmentRequestsService {
  private readonly logger = new Logger(EnrollmentRequestsService.name);

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(AcademicsRepository) private readonly academics: AcademicsRepository,
    @Inject(AvailabilityRepository) private readonly availability: AvailabilityRepository,
    @Optional()
    @Inject(PCE_STAGE2_TRIGGER)
    private readonly stage2Trigger?: Stage2ModuleTrigger,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional()
    @Inject(BookingService)
    private readonly booking?: BookingService,
  ) {}

  private async enqueueStage2Module1(
    enrollmentId: string,
    studentId: string,
    requestKind: EnrollmentRequestKind,
    bookedLessonId?: string,
  ): Promise<void> {
    if (!this.stage2Trigger) return;
    try {
      // Never strip an active trial enrollment's PCE framework on unpaid checkout creation.
      // Trial -> Paid framework + packages + plans transfer runs atomically after payment settlement.
      if (requestKind === 'upgrade') {
        return;
      }
      if (requestKind === 'standard') {
        const hasTrial = this.stage2Trigger.hasTrialFramework
          ? await this.stage2Trigger.hasTrialFramework(studentId, enrollmentId)
          : false;
        if (hasTrial) {
          return;
        }
      }
      if (bookedLessonId && this.stage2Trigger.triggerStage2ThenStage3) {
        await this.stage2Trigger.triggerStage2ThenStage3(enrollmentId, studentId, bookedLessonId);
        return;
      }
      await this.stage2Trigger.triggerStage2Module1(enrollmentId, studentId);
    } catch (error) {
      this.logger.warn(
        `Non-blocking Stage 2 Module 1 trigger failed for enrollment ${enrollmentId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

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

  private async eligibleForSelfEnrollment(sql: SqlClient, studentId: string, lock = false) {
    const result = await sql.query(
      `SELECT p.user_id FROM student_profiles p JOIN users u ON u.id=p.user_id
       WHERE p.user_id=$1 AND u.status='active'
         AND EXISTS (SELECT 1 FROM user_roles WHERE user_id=p.user_id AND role='student')
       ${lock ? 'FOR UPDATE OF p' : ''}`,
      [studentId],
    );
    return result.rowCount === 1;
  }

  private async hasAnyEnrollment(sql: SqlClient, studentId: string) {
    const res = await sql.query(`SELECT 1 FROM enrollments WHERE student_id=$1 LIMIT 1`, [
      studentId,
    ]);
    if ((res.rowCount ?? 0) >= 1) return true;
    if (this.stage2Trigger?.hasTrialFramework) {
      return this.stage2Trigger.hasTrialFramework(
        studentId,
        '00000000-0000-0000-0000-000000000000',
      );
    }
    return false;
  }

  private async hasCurrentEnrollment(sql: SqlClient, studentId: string, courseId?: string) {
    return (
      (
        await sql.query(
          `SELECT 1 FROM enrollments WHERE student_id=$1 AND ($2::uuid IS NULL OR course_id=$2) AND status IN ('active','paused') LIMIT 1`,
          [studentId, courseId ?? null],
        )
      ).rowCount === 1
    );
  }

  private async hasOpenRequestForCourse(
    sql: SqlClient,
    studentId: string,
    courseId: string,
    excludeRequestId?: string,
  ) {
    return (
      (
        await sql.query(
          `SELECT 1 FROM enrollment_requests
           WHERE student_id=$1 AND course_id=$2 AND id IS DISTINCT FROM $3::uuid
             AND status IN ('pending','needs_change')
           LIMIT 1`,
          [studentId, courseId, excludeRequestId ?? null],
        )
      ).rowCount === 1
    );
  }

  private async hasUsedTrial(sql: SqlClient, studentId: string, excludeRequestId?: string) {
    const row = (
      await sql.query<{ used: boolean }>(
        `SELECT (
           EXISTS (
             SELECT 1 FROM enrollment_requests r
             WHERE r.student_id=$1 AND r.id IS DISTINCT FROM $2::uuid
               AND r.request_kind='trial' AND r.status<>'withdrawn'
           )
           OR EXISTS (
             SELECT 1 FROM payment_records p
             JOIN enrollments e ON e.id=p.enrollment_id
             WHERE e.student_id=$1
               AND p.method='complimentary' AND p.status='confirmed'
           )
           OR EXISTS (
             SELECT 1 FROM enrollments e JOIN courses c ON c.id=e.course_id
             WHERE e.student_id=$1 AND c.price_vnd = 0
           )
         ) AS used`,
        [studentId, excludeRequestId ?? null],
      )
    ).rows[0];
    return Boolean(row?.used);
  }

  private async loadAvailableCourse(
    sql: SqlClient,
    courseId: string,
    requestKind: EnrollmentRequestKind = 'standard',
  ): Promise<
    | { id: string; package_units: number; price_vnd: number; lesson_duration_minutes: number }
    | undefined
  > {
    const row = (
      await sql.query<{
        id: string;
        code: string;
        package_units: number;
        price_vnd: string | number;
        is_trial_eligible: boolean;
      }>(
        'SELECT id, code, package_units, price_vnd, is_trial_eligible FROM courses WHERE id=$1 AND active=TRUE',
        [courseId],
      )
    ).rows[0];
    if (!row) return undefined;
    const priceVnd = Number(row.price_vnd);
    if (priceVnd <= 0 && requestKind !== 'trial') return undefined;
    if (
      requestKind === 'trial' &&
      !isCourseTrialEligible({ is_trial_eligible: row.is_trial_eligible, price_vnd: priceVnd })
    ) {
      return undefined;
    }
    const durationRow = (
      await sql.query<{ lesson_duration_minutes?: number }>(
        'SELECT lesson_duration_minutes FROM courses WHERE id=$1',
        [courseId],
      )
    ).rows[0];
    return {
      id: row.id,
      package_units: row.package_units,
      price_vnd: priceVnd,
      lesson_duration_minutes: Number(durationRow?.lesson_duration_minutes ?? 60),
    };
  }

  private async availableCourse(sql: SqlClient, courseId: string) {
    return Boolean(await this.loadAvailableCourse(sql, courseId, 'standard'));
  }

  private async validateSelection(
    sql: SqlClient,
    studentId: string,
    selection: EnrollmentSelection,
    requestKind: EnrollmentRequestKind,
  ) {
    if (studentId === selection.mentor_id) throw new AppError(422, 'SELF_MENTORING_NOT_ALLOWED');
    const course = await this.loadAvailableCourse(sql, selection.course_id, requestKind);
    if (!course) throw new AppError(409, 'ENROLLMENT_COURSE_UNAVAILABLE');
    await requireFirstPurchaseTeacher(
      sql,
      selection.mentor_id,
      false,
      this.config.env.MEETING_LINK_PROVIDER !== 'manual',
      { requirePublicOrExistingMentorForStudentId: studentId },
    );
    const policyConfig = await this.platformSettings?.getSchedulingPolicy();
    await requireFirstPurchaseSlots(
      sql,
      this.availability,
      studentId,
      selection.mentor_id,
      this.clock.now(),
      course.lesson_duration_minutes,
      policyConfig,
      true,
    );
    return course;
  }

  private async grantComplimentaryTrialCredit(
    tx: SqlClient,
    actor: Actor,
    enrollmentId: string,
    requestId: string,
    units: number,
  ) {
    const paymentId = randomUUID();
    const now = this.clock.now();
    await tx.query(
      `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at,created_at)
       VALUES($1,$2,0,$3,'complimentary',$4,'confirmed',$5,$6,$6)`,
      [paymentId, enrollmentId, units, `TRIAL-${requestId}`, actor.id, now],
    );
    await tx.query(`INSERT INTO credit_movements(id,payment_id,actor_id) VALUES($1,$2,$3)`, [
      randomUUID(),
      paymentId,
      actor.id,
    ]);
    await tx.query(
      `INSERT INTO payment_credit_lots(id,payment_id,enrollment_id,total_units,remaining_units,held_units,refunded_units,amount_vnd,lot_source)
       VALUES($1,$2,$3,$4,$4,0,0,0,'confirmed_payment')`,
      [randomUUID(), paymentId, enrollmentId, units],
    );
  }

  private async confirmEnrollment(
    tx: SqlClient,
    actor: Actor,
    id: string,
    studentId: string,
    selection: EnrollmentSelection,
    requestKind: EnrollmentRequestKind,
    course: { package_units: number; price_vnd: number },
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
    if (requestKind === 'trial') {
      await this.grantComplimentaryTrialCredit(
        tx,
        actor,
        enrollment.id,
        id,
        complimentaryTrialUnitsForCourse(course),
      );
    }
    return enrollment.id;
  }

  async catalog(actor: Actor): Promise<StudentCatalog> {
    requireRole(actor, 'student');
    const [coursesRes, enrollmentsRes, openRequestsRes, trialUsed] = await Promise.all([
      this.db.query<AvailableCourseRow & { price_vnd: string | number }>(
        `SELECT id, code, title, description, cefr_from, cefr_to, package_units, lesson_duration_minutes,
                price_vnd, onboarding_policy, syllabus_json, is_trial_eligible, active, version,
                to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
         FROM courses
         WHERE active = TRUE
         ORDER BY created_at DESC, id DESC`,
      ),
      this.db.query<{ id: string; course_id: string }>(
        `SELECT id, course_id FROM enrollments WHERE student_id=$1 AND status IN ('active','paused')`,
        [actor.id],
      ),
      this.db.query<{ course_id: string }>(
        `SELECT course_id FROM enrollment_requests WHERE student_id=$1 AND status IN ('pending','needs_change')`,
        [actor.id],
      ),
      this.hasUsedTrial(this.db, actor.id),
    ]);

    const enrollmentByCourse = new Map<string, string>();
    for (const row of enrollmentsRes.rows) {
      if (!enrollmentByCourse.has(row.course_id)) enrollmentByCourse.set(row.course_id, row.id);
    }
    const openCourseIds = new Set(openRequestsRes.rows.map((r) => r.course_id));

    return {
      items: coursesRes.rows.map((row) => ({
        id: row.id,
        code: row.code,
        title: row.title,
        description: row.description ?? null,
        cefr_from: row.cefr_from ?? null,
        cefr_to: row.cefr_to ?? null,
        package_units: Number(row.package_units),
        lesson_duration_minutes: Number(row.lesson_duration_minutes ?? 60),
        price_vnd: Number(row.price_vnd),
        onboarding_policy: row.onboarding_policy,
        syllabus_json: Array.isArray(row.syllabus_json) ? row.syllabus_json : [],
        active: row.active,
        version: Number(row.version),
        created_at: row.created_at,
        is_trial_eligible: isCourseTrialEligible({
          is_trial_eligible: row.is_trial_eligible,
          price_vnd: Number(row.price_vnd),
        }),
        already_enrolled: enrollmentByCourse.has(row.id) || openCourseIds.has(row.id),
        active_enrollment_id: enrollmentByCourse.get(row.id) ?? null,
      })),
      trial_used: trialUsed,
    };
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

  async submit(actor: Actor, input: EnrollmentSubmission, key: unknown) {
    requireRole(actor, 'student');
    const postCommit: {
      enrollmentId: string | null;
      requestKind: EnrollmentRequestKind | null;
      bookedLessonId: string | null;
      meetingContext: LessonMeetingContext | null;
    } = {
      enrollmentId: null,
      requestKind: null,
      bookedLessonId: null,
      meetingContext: null,
    };
    const result = await this.idem.execute(
      actor,
      `${studentScope}:create`,
      key,
      input,
      async (tx) => {
        if (!(await this.eligibleForSelfEnrollment(tx, actor.id, true)))
          throw new AppError(404, 'NOT_FOUND');
        const requestKind: EnrollmentRequestKind = input.request_kind ?? 'standard';
        if (input.initial_slot && requestKind !== 'trial') {
          throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
            { path: ['initial_slot'], code: 'INVALID_VALUE' },
          ]);
        }
        if (await this.hasOpenRequestForCourse(tx, actor.id, input.course_id))
          throw new AppError(409, 'ENROLLMENT_REQUEST_EXISTS');
        if (await this.hasCurrentEnrollment(tx, actor.id, input.course_id))
          throw new AppError(409, 'ENROLLMENT_EXISTS');
        if (requestKind === 'trial' && (await this.hasUsedTrial(tx, actor.id)))
          throw new AppError(409, 'TRIAL_ALREADY_USED');
        if (requestKind === 'upgrade' && !(await this.hasAnyEnrollment(tx, actor.id)))
          throw new AppError(409, 'INVALID_STATE');
        const course = await this.validateSelection(tx, actor.id, input, requestKind);
        const requestId = randomUUID();
        await tx.query(
          'INSERT INTO enrollment_requests(id,student_id,course_id,mentor_id,request_kind) VALUES($1,$2,$3,$4,$5)',
          [requestId, actor.id, input.course_id, input.mentor_id, requestKind],
        );
        await appendAudit(tx, actor, 'enrollment_request.created', 'enrollment_request', requestId);
        const enrollmentId = await this.confirmEnrollment(
          tx,
          actor,
          requestId,
          actor.id,
          input,
          requestKind,
          course,
        );
        let bookedLessonId: string | undefined;
        let meetingContext: LessonMeetingContext | null = null;
        if (input.initial_slot) {
          if (!this.booking) {
            throw new Error('BookingService provider is required for initial_slot booking');
          }
          const booked = await this.booking.bookLessonInTx(tx, actor, {
            enrollment_id: enrollmentId,
            availability_id: input.initial_slot.availability_id,
            starts_at: input.initial_slot.starts_at,
          });
          bookedLessonId = booked.lesson.id;
          meetingContext = booked.meetingContext;
        }
        await appendAudit(
          tx,
          actor,
          'enrollment_request.self_confirmed',
          'enrollment_request',
          requestId,
        );
        const body = await this.byId(tx, requestId);
        postCommit.enrollmentId = enrollmentId;
        postCommit.requestKind = requestKind;
        postCommit.bookedLessonId = bookedLessonId ?? null;
        postCommit.meetingContext = meetingContext;
        return {
          status: 201,
          body: bookedLessonId ? { ...body, booked_lesson_id: bookedLessonId } : body,
        };
      },
      () => requireRole(actor, 'student'),
    );
    if (postCommit.meetingContext && this.booking) {
      try {
        await this.booking.provisionBookedLessonMeeting(postCommit.meetingContext);
      } catch (error) {
        this.logger.warn(
          `Non-blocking Meet link provisioning failed for lesson ${postCommit.meetingContext.lessonId}: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      }
    }
    if (postCommit.enrollmentId && postCommit.requestKind) {
      await this.enqueueStage2Module1(
        postCommit.enrollmentId,
        actor.id,
        postCommit.requestKind,
        postCommit.bookedLessonId ?? undefined,
      );
    }
    return result;
  }

  async update(actor: Actor, id: string, input: EnrollmentSelectionUpdate, key: unknown) {
    requireRole(actor, 'student');
    let confirmedEnrollment: { enrollmentId: string; requestKind: EnrollmentRequestKind } | null =
      null;
    const result = await this.idem.execute(
      actor,
      `${studentScope}:${id}`,
      key,
      input,
      async (tx) => {
        if (!(await this.eligibleForSelfEnrollment(tx, actor.id, true)))
          throw new AppError(404, 'NOT_FOUND');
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
        const requestKind: EnrollmentRequestKind =
          input.request_kind ?? row.request_kind ?? 'standard';
        if (await this.hasOpenRequestForCourse(tx, actor.id, input.course_id, id))
          throw new AppError(409, 'ENROLLMENT_REQUEST_EXISTS');
        if (await this.hasCurrentEnrollment(tx, actor.id, input.course_id))
          throw new AppError(409, 'ENROLLMENT_EXISTS');
        if (requestKind === 'trial' && (await this.hasUsedTrial(tx, actor.id, id)))
          throw new AppError(409, 'TRIAL_ALREADY_USED');
        if (requestKind === 'upgrade' && !(await this.hasAnyEnrollment(tx, actor.id)))
          throw new AppError(409, 'INVALID_STATE');
        const course = await this.validateSelection(tx, actor.id, input, requestKind);
        await tx.query(`UPDATE enrollment_requests SET request_kind=$2 WHERE id=$1`, [
          id,
          requestKind,
        ]);
        const enrollmentId = await this.confirmEnrollment(
          tx,
          actor,
          id,
          actor.id,
          input,
          requestKind,
          course,
        );
        confirmedEnrollment = { enrollmentId, requestKind };
        await appendAudit(tx, actor, 'enrollment_request.self_confirmed', 'enrollment_request', id);
        return { status: 200, body: await this.byId(tx, id) };
      },
      () => requireRole(actor, 'student'),
    );
    if (confirmedEnrollment) {
      const target: { enrollmentId: string; requestKind: EnrollmentRequestKind } =
        confirmedEnrollment;
      await this.enqueueStage2Module1(target.enrollmentId, actor.id, target.requestKind);
    }
    return result;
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

  async review(actor: Actor, id: string, input: EnrollmentRequestReview, key: unknown) {
    requirePermission(actor, 'academics.manage');
    let confirmed: {
      enrollmentId: string;
      studentId: string;
      requestKind: EnrollmentRequestKind;
    } | null = null;
    const result = await this.idem.execute(
      actor,
      `${queueScope}:${id}`,
      key,
      input,
      async (tx) => {
        const candidate = await this.byId(tx, id);
        if (!(await this.eligibleForSelfEnrollment(tx, candidate.student_id, true)))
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
          const requestKind: EnrollmentRequestKind = row.request_kind ?? 'standard';
          if (await this.hasCurrentEnrollment(tx, row.student_id, row.course_id))
            throw new AppError(409, 'ENROLLMENT_EXISTS');
          if (requestKind === 'trial' && (await this.hasUsedTrial(tx, row.student_id, id)))
            throw new AppError(409, 'TRIAL_ALREADY_USED');
          if (requestKind === 'upgrade' && !(await this.hasAnyEnrollment(tx, row.student_id)))
            throw new AppError(409, 'INVALID_STATE');
          const course = await this.validateSelection(tx, row.student_id, row, requestKind);
          const enrollmentId = await this.confirmEnrollment(
            tx,
            actor,
            id,
            row.student_id,
            row,
            requestKind,
            course,
          );
          confirmed = { enrollmentId, studentId: row.student_id, requestKind };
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
    if (confirmed) {
      const target: {
        enrollmentId: string;
        studentId: string;
        requestKind: EnrollmentRequestKind;
      } = confirmed;
      await this.enqueueStage2Module1(target.enrollmentId, target.studentId, target.requestKind);
    }
    return result;
  }
}
