import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requireAnyPermission,
  requirePermission,
  requireRole,
} from '../../shared/authorization/actor';
import { AppConfig } from '../../shared/config/app-config';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { AppError, checkVersion } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { validateMeetingUrl } from '../../shared/validation/meeting-url';
import { appendAudit } from '../audit/audit.public';
import { enrollmentFor } from './academics.public';
import type { Enrollment } from './academics.public';
import { AcademicsRepository } from './academics.repository';
import {
  checkFirstPurchaseSelectionChange,
  firstPurchaseBooking,
  requireFirstPurchaseSlots,
  requireFirstPurchaseTeacher,
  checkFirstPurchaseRoomRemoval,
} from './first-purchase.policy';
import { AvailabilityRepository } from '../scheduling/availability.repository';
import type {
  adminTeacherProfilePatch,
  courseInput,
  coursePatch,
  courseQuery,
  enrollmentInput,
  enrollmentPatch,
  enrollmentQuery,
  studentPatch,
  teacherPayoutAccountPatch,
  teacherProfilePatch,
} from './academics.dto';

const ENROLLMENT_READ_PERMISSIONS = [
  'academics.view',
  'academics.manage',
  'billing.view',
  'billing.manage',
  'billing.refunds.approve',
  'scheduling.view',
  'scheduling.manage',
] as const;

function enrollmentRead(
  actor: Actor,
  row: Enrollment & {
    student_display_name?: string;
    mentor_display_name?: string;
    credits_available?: number;
  },
) {
  const {
    agreed_price_vnd: price,
    student_display_name: name,
    mentor_display_name: mentorName,
    credits_available: creditsAvailable,
    ...educational
  } = row;
  const admin = isAdminWithAnyPermission(actor, ...ENROLLMENT_READ_PERMISSIONS);
  const canRecordPayment = isAdminWithPermission(actor, 'billing.manage');
  const ownsPayment = actor.roles.includes('student') && actor.id === row.student_id;
  return {
    ...educational,
    ...((admin || ownsPayment) && { agreed_price_vnd: price }),
    ...(admin && { can_record_payment: canRecordPayment && row.status !== 'closed' }),
    ...(admin && name !== undefined && { student_display_name: name }),
    ...(admin && mentorName !== undefined && { mentor_display_name: mentorName }),
    ...(admin && creditsAvailable !== undefined && { credits_available: creditsAvailable }),
  };
}

@Injectable()
export class AcademicsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AcademicsRepository) private readonly repo: AcademicsRepository,
    @Inject(Idempotency) private readonly idem?: Idempotency,
    @Inject(AppConfig) private readonly config?: AppConfig,
    @Inject(Clock) private readonly clock?: Clock,
    @Inject(AvailabilityRepository)
    private readonly availability: AvailabilityRepository = new AvailabilityRepository(),
  ) {}
  async createCourse(actor: Actor, input: z.input<typeof courseInput>) {
    requirePermission(actor, 'academics.manage');
    return this.db.transaction((tx) => this.repo.createCourse(tx, actor, input));
  }
  patchCourse(actor: Actor, id: string, input: z.infer<typeof coursePatch>) {
    requirePermission(actor, 'academics.manage');
    return this.db.transaction(async (tx) => {
      const row = await this.repo.course(tx, id, true);
      checkVersion(row.version, input.version);
      const updated = await this.repo.updateCourse(tx, id, input);
      await appendAudit(tx, actor, 'course.updated', 'course', id, {
        reason: input.reason,
        version: updated.version,
      });
      return updated;
    });
  }
  courses(actor: Actor, input: z.infer<typeof courseQuery>) {
    const canViewAllCourses = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    if (!canViewAllCourses) {
      if (input.status === 'inactive' || (input.status as string | undefined) === 'all') {
        throw new AppError(403, 'FORBIDDEN');
      }
      return this.repo.courses({ ...input, status: 'active' });
    }
    return this.repo.courses(input);
  }
  async createEnrollment(actor: Actor, input: z.infer<typeof enrollmentInput>) {
    requirePermission(actor, 'academics.manage');
    if (input.student_id === input.mentor_id) throw new AppError(422, 'SELF_MENTORING_NOT_ALLOWED');
    return this.db.transaction((tx) => this.repo.createEnrollment(tx, actor, input));
  }
  async createEnrollmentIdempotent(
    actor: Actor,
    input: z.infer<typeof enrollmentInput>,
    key: unknown,
  ) {
    requirePermission(actor, 'academics.manage');
    if (!this.idem) throw new Error('Idempotency provider is required');
    return this.idem.execute(
      actor,
      'POST /enrollments',
      key,
      input,
      async (tx) => {
        if (input.student_id === input.mentor_id)
          throw new AppError(422, 'SELF_MENTORING_NOT_ALLOWED');
        return { status: 201, body: await this.repo.createEnrollment(tx, actor, input) };
      },
      () => requirePermission(actor, 'academics.manage'),
    );
  }
  async enrollments(actor: Actor, input: z.infer<typeof enrollmentQuery>) {
    if (input.role) {
      requireRole(actor, input.role);
      if (input.role === 'admin') {
        requireAnyPermission(actor, ...ENROLLMENT_READ_PERMISSIONS);
      }
      actor = { ...actor, roles: [input.role] };
    }
    if (input.q) requireAnyPermission(actor, ...ENROLLMENT_READ_PERMISSIONS);
    const page = await this.repo.enrollments(actor, input);
    return { ...page, items: page.items.map((row) => enrollmentRead(actor, row)) };
  }
  async enrollment(actor: Actor, id: string) {
    const row = await enrollmentFor(this.db, actor, id);
    if (!isAdminWithAnyPermission(actor, ...ENROLLMENT_READ_PERMISSIONS))
      return enrollmentRead(actor, row);
    const [student, credits_available] = await Promise.all([
      this.repo.student(this.db, actor, row.student_id),
      this.repo.creditsAvailable(this.db, row.id),
    ]);
    return enrollmentRead(actor, {
      ...row,
      student_display_name: student.display_name,
      credits_available,
    });
  }
  patchEnrollment(actor: Actor, id: string, input: z.infer<typeof enrollmentPatch>) {
    requirePermission(actor, 'academics.manage');
    return this.db.transaction(async (tx) => {
      const row = await enrollmentFor(tx, actor, id, 'read', true);
      checkVersion(row.version, input.version);
      if (input.status === 'closed' && (await this.repo.hasOutstandingLessons(tx, id)))
        throw new AppError(409, 'ACTIVE_LESSONS');
      const now = this.clock?.now() ?? new Date();
      const nextMentor = input.mentor_id !== row.mentor_id ? input.mentor_id : undefined;
      if (input.status === 'closed' || nextMentor)
        await checkFirstPurchaseSelectionChange(tx, id, now);
      if (input.mentor_id && input.mentor_id === row.student_id)
        throw new AppError(422, 'SELF_MENTORING_NOT_ALLOWED');
      if (input.mentor_id && !(await this.repo.isActiveTeacher(tx, input.mentor_id)))
        throw new AppError(404, 'NOT_FOUND');
      const purchase = nextMentor ? await firstPurchaseBooking(tx, id) : undefined;
      if (purchase?.paid && !input.learner_consented_to_mentor_change)
        throw new AppError(409, 'MENTOR_CHANGE_CONSENT_REQUIRED');
      if (nextMentor && purchase?.mentor_required) {
        if (await this.repo.hasOutstandingLessons(tx, id))
          throw new AppError(409, 'FIRST_LESSON_ALREADY_BOOKED');
        const autoProvision = (this.config?.env.MEETING_LINK_PROVIDER ?? 'manual') !== 'manual';
        await requireFirstPurchaseTeacher(tx, nextMentor, true, autoProvision);
        await requireFirstPurchaseSlots(tx, this.availability, row.student_id, nextMentor, now);
      }
      const updated = await this.repo.updateEnrollment(tx, id, input);
      await appendAudit(tx, actor, 'enrollment.updated', 'enrollment', id, {
        reason: input.reason,
        ...(purchase?.paid && { learner_consented_to_mentor_change: true }),
      });
      const student = await this.repo.student(tx, actor, updated.student_id);
      const credits_available = await this.repo.creditsAvailable(tx, updated.id);
      return enrollmentRead(actor, {
        ...updated,
        student_display_name: student.display_name,
        credits_available,
      });
    });
  }
  student(actor: Actor, id: string) {
    return this.repo.student(this.db, actor, id);
  }
  patchStudent(actor: Actor, id: string, input: z.infer<typeof studentPatch>) {
    return this.db.transaction((tx) => this.repo.patchStudent(tx, actor, id, input));
  }
  teacherProfile(actor: Actor) {
    requireRole(actor, 'teacher');
    return this.repo.teacherProfile(this.db, actor.id);
  }
  patchTeacherProfile(actor: Actor, input: z.infer<typeof teacherProfilePatch>) {
    requireRole(actor, 'teacher');
    if (!this.config) throw new Error('AppConfig provider is required');
    const meetingHosts = this.config.env.MEETING_HOSTS;
    return this.db.transaction(async (tx) => {
      const row = await this.repo.teacherProfile(tx, actor.id, true);
      checkVersion(row.version, input.version);
      const defaultMeetingUrl =
        input.default_meeting_url !== null
          ? validateMeetingUrl(input.default_meeting_url, meetingHosts)
          : null;
      if (defaultMeetingUrl === null && row.default_meeting_url !== null) {
        await checkFirstPurchaseRoomRemoval(tx, actor.id, this.clock?.now() ?? new Date());
      }
      const updated = await this.repo.updateTeacherDefaultMeetingUrl(
        tx,
        actor.id,
        defaultMeetingUrl,
      );
      await appendAudit(
        tx,
        actor,
        'teacher_profile.meeting_url_updated',
        'teacher_profile',
        actor.id,
        {
          previous_version: row.version,
          version: updated.version,
          has_url: updated.default_meeting_url !== null,
        },
      );
      return updated;
    });
  }
  teacherPayoutAccount(actor: Actor) {
    requireRole(actor, 'teacher');
    return this.repo.teacherPayoutAccount(this.db, actor.id);
  }
  patchTeacherPayoutAccount(actor: Actor, input: z.infer<typeof teacherPayoutAccountPatch>) {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      const row = await this.repo.teacherPayoutAccount(tx, actor.id, true);
      checkVersion(row.version, input.version);
      const updated = await this.repo.updateTeacherPayoutAccount(tx, actor.id, input);
      await appendAudit(
        tx,
        actor,
        'teacher_profile.payout_account_updated',
        'teacher_profile',
        actor.id,
        {
          previous_version: row.version,
          version: updated.version,
        },
      );
      return updated;
    });
  }
  teachers(input: {
    limit: number;
    cursor?: string | undefined;
    first_purchase?: 'true' | undefined;
  }) {
    const requireDefaultMeetingUrl =
      Boolean(input.first_purchase) &&
      (this.config?.env.MEETING_LINK_PROVIDER ?? 'manual') === 'manual';
    return this.repo.teachers({ ...input, requireDefaultMeetingUrl });
  }
  adminTeacherProfile(actor: Actor, teacherId: string) {
    requireAnyPermission(
      actor,
      'users.view',
      'users.manage',
      'academics.view',
      'academics.manage',
      'billing.view',
      'billing.manage',
      'payroll.manage',
    );
    return this.repo.adminTeacherProfile(this.db, teacherId);
  }
  patchAdminTeacherProfile(
    actor: Actor,
    teacherId: string,
    input: z.infer<typeof adminTeacherProfilePatch>,
  ) {
    requireAnyPermission(actor, 'users.manage', 'academics.manage');
    return this.db.transaction(async (tx) => {
      const row = await this.repo.adminTeacherProfile(tx, teacherId, true);
      checkVersion(row.version, input.version);
      const updated = await this.repo.updateAdminTeacherProfile(tx, teacherId, input);
      await appendAudit(tx, actor, 'teacher_profile.updated', 'teacher_profile', teacherId, {
        previous_version: row.version,
        version: updated.version,
      });
      return updated;
    });
  }
}
