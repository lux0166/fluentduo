import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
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
import { extractFileExtension, validateAttachmentUpload } from '../../shared/storage/file-policy';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import { validateMeetingUrl } from '../../shared/validation/meeting-url';
import { appendAudit } from '../audit/audit.public';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import {
  deliverAdminNotification,
  deliverNotificationAndEmail,
} from '../notifications/notifications.public';
import { enrollmentFor } from './academics.public';
import type { Enrollment } from './academics.public';
import { AcademicsRepository, type PendingTeacherProfile } from './academics.repository';
import { COURSE_CEFR_LEVELS } from './academics.dto';
import {
  checkFirstPurchaseSelectionChange,
  firstPurchaseBooking,
  requireFirstPurchaseSlots,
  requireFirstPurchaseTeacher,
  checkFirstPurchaseRoomRemoval,
} from './first-purchase.policy';
import { AvailabilityRepository } from '../scheduling/availability.repository';
import { bookingWindow, MINUTE_MS } from '../scheduling/scheduling.policy';
import type {
  adminTeacherProfileApprovalInput,
  adminTeacherProfilePatch,
  courseInput,
  coursePatch,
  courseQuery,
  enrollmentInput,
  enrollmentPatch,
  enrollmentQuery,
  publicCourseQuery,
  publicTeacherQuery,
  studentPatch,
  teacherPayoutAccountPatch,
  teacherProfilePatch,
} from './academics.dto';

const ALLOWED_AVATAR_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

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
    @Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
  ) {}
  maxAvatarUploadBytes(): number {
    return Math.min(this.storage?.maxUploadBytes ?? MAX_AVATAR_BYTES, MAX_AVATAR_BYTES);
  }
  async createCourse(actor: Actor, input: z.input<typeof courseInput>) {
    requirePermission(actor, 'academics.manage');
    if (input.price_vnd === 0 && input.package_units !== 1) {
      throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
        { path: ['package_units'], code: 'INVALID_VALUE' },
      ]);
    }
    return this.db.transaction((tx) => this.repo.createCourse(tx, actor, input));
  }
  patchCourse(actor: Actor, id: string, input: z.infer<typeof coursePatch>) {
    requirePermission(actor, 'academics.manage');
    return this.db.transaction(async (tx) => {
      const row = await this.repo.course(tx, id, true);
      checkVersion(row.version, input.version);
      const nextPriceVnd = input.price_vnd ?? Number(row.price_vnd);
      const nextPackageUnits = input.package_units ?? Number(row.package_units);
      if (nextPriceVnd === 0 && nextPackageUnits !== 1) {
        throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
          { path: ['package_units'], code: 'INVALID_VALUE' },
        ]);
      }
      const nextFrom = Object.hasOwn(input, 'cefr_from')
        ? (input.cefr_from ?? null)
        : row.cefr_from;
      const nextTo = Object.hasOwn(input, 'cefr_to') ? (input.cefr_to ?? null) : row.cefr_to;
      if (
        nextFrom &&
        nextTo &&
        COURSE_CEFR_LEVELS.indexOf(nextFrom) > COURSE_CEFR_LEVELS.indexOf(nextTo)
      ) {
        throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
          { path: ['cefr_to'], code: 'INVALID_VALUE' },
        ]);
      }
      const updated = await this.repo.updateCourse(tx, id, input);
      await appendAudit(tx, actor, 'course.updated', 'course', id, {
        reason: input.reason,
        version: updated.version,
      });
      return updated;
    });
  }
  publicCourses(input: z.infer<typeof publicCourseQuery>) {
    return this.repo.publicCourses(input);
  }
  publicCourse(id: string) {
    return this.repo.publicCourseById(id);
  }
  publicTeachers(input: z.infer<typeof publicTeacherQuery>) {
    return this.repo.publicTeachers(input);
  }
  publicTeacher(id: string) {
    return this.repo.publicTeacherById(id);
  }
  async publicTeacherAvatar(teacherId: string) {
    if (!this.storage || !this.storage.isEnabled()) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const key = await this.repo.teacherAvatarKey(this.db, teacherId, { requirePublic: true });
    return this.storage.getObject(key);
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
        const courseDuration =
          (
            await tx.query<{ lesson_duration_minutes: number }>(
              'SELECT lesson_duration_minutes FROM courses WHERE id=$1',
              [row.course_id],
            )
          ).rows[0]?.lesson_duration_minutes ?? 60;
        const policyConfig = await this.platformSettings?.getSchedulingPolicy();
        await requireFirstPurchaseTeacher(tx, nextMentor, true, autoProvision);
        await requireFirstPurchaseSlots(
          tx,
          this.availability,
          row.student_id,
          nextMentor,
          now,
          courseDuration,
          policyConfig,
        );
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
    const config = this.config;
    return (async () => {
      const meetingHosts =
        (await this.platformSettings?.getAllowedMeetingHostsCsv()) ?? config.env.MEETING_HOSTS;
      const now = this.clock?.now() ?? new Date();
      return this.db.transaction(async (tx) => {
        const row = await this.repo.teacherProfile(tx, actor.id, true);
        checkVersion(row.version, input.version);

        const hasDefaultMeetingUrl = input.default_meeting_url !== undefined;
        let defaultMeetingUrl: string | null = row.default_meeting_url;
        if (hasDefaultMeetingUrl) {
          defaultMeetingUrl =
            input.default_meeting_url !== null && input.default_meeting_url !== undefined
              ? validateMeetingUrl(input.default_meeting_url, meetingHosts)
              : null;
          if (defaultMeetingUrl === null && row.default_meeting_url !== null) {
            await checkFirstPurchaseRoomRemoval(tx, actor.id, now);
          }
        }

        const publicPatch: PendingTeacherProfile = {};
        if (input.bio !== undefined) publicPatch.bio = input.bio;
        if (input.headline !== undefined) publicPatch.headline = input.headline;
        if (input.specialties !== undefined) publicPatch.specialties = input.specialties;
        if (input.experience_years !== undefined)
          publicPatch.experience_years = input.experience_years;
        if (input.languages !== undefined) publicPatch.languages = input.languages;
        if (input.intro_video_url !== undefined)
          publicPatch.intro_video_url = input.intro_video_url;
        if (input.certifications !== undefined) publicPatch.certifications = input.certifications;
        if (input.is_listed_publicly !== undefined)
          publicPatch.is_listed_publicly = input.is_listed_publicly;

        const hasPendingUpdate = Object.keys(publicPatch).length > 0;
        const mergedPending: PendingTeacherProfile | null = hasPendingUpdate
          ? { ...(row.pending_profile_json ?? {}), ...publicPatch }
          : null;

        const hasMaxLessonsPerDay = Object.hasOwn(input, 'max_lessons_per_day');
        const hasSchedulingUpdate =
          input.timezone !== undefined || input.buffer_minutes !== undefined || hasMaxLessonsPerDay;

        const updated = await this.repo.updateTeacherProfile(tx, actor.id, {
          hasDefaultMeetingUrl,
          defaultMeetingUrl,
          timezone: input.timezone,
          bufferMinutes: input.buffer_minutes,
          hasMaxLessonsPerDay,
          maxLessonsPerDay: input.max_lessons_per_day,
          hasPendingUpdate,
          pendingProfile: mergedPending,
        });

        if (hasSchedulingUpdate) {
          await appendAudit(
            tx,
            actor,
            'teacher_profile.scheduling_preferences_updated',
            'teacher_profile',
            actor.id,
            {
              previous_version: row.version,
              version: updated.version,
              timezone: updated.timezone,
              buffer_minutes: updated.buffer_minutes,
              max_lessons_per_day: updated.max_lessons_per_day,
            },
          );
        }

        if (hasDefaultMeetingUrl) {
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
        }
        if (hasPendingUpdate) {
          await appendAudit(
            tx,
            actor,
            'teacher_profile.pending_review_submitted',
            'teacher_profile',
            actor.id,
            {
              previous_version: row.version,
              version: updated.version,
              status: 'pending_review',
            },
          );
          await deliverAdminNotification(tx, {
            dedupePrefix: `teacher_profile:pending:${actor.id}:${updated.version}`,
            title: 'Hồ sơ giáo viên chờ duyệt',
            body: `${updated.display_name} vừa cập nhật hồ sơ công khai và đang chờ phê duyệt.`,
            now,
            permissions: ['academics.manage'],
            actionUrl: `/admin/tai-khoan?vai-tro=teacher&tai-khoan=${actor.id}`,
          });
        }
        return updated;
      });
    })();
  }
  async uploadTeacherAvatar(
    actor: Actor,
    file: { originalName: string; reportedMimeType?: string | undefined; buffer: Buffer },
  ) {
    requireRole(actor, 'teacher');
    if (!this.storage || !this.storage.isEnabled()) {
      throw new AppError(
        503,
        'R2_STORAGE_DISABLED',
        'Object storage is currently disabled in server configuration',
      );
    }
    const validated = validateAttachmentUpload(file, this.maxAvatarUploadBytes());
    if (!ALLOWED_AVATAR_MIMES.has(validated.mimeType)) {
      throw new AppError(
        415,
        'UNSUPPORTED_FILE_TYPE',
        'Chỉ hỗ trợ tệp ảnh PNG, JPEG, WebP hoặc GIF cho ảnh đại diện',
      );
    }
    const existing = await this.repo.teacherProfile(this.db, actor.id);
    const ext =
      extractFileExtension(validated.fileName) ||
      (validated.mimeType === 'image/png'
        ? '.png'
        : validated.mimeType === 'image/webp'
          ? '.webp'
          : validated.mimeType === 'image/gif'
            ? '.gif'
            : '.jpg');
    const stored = await this.storage.putObject({
      relativeKey: `teachers/${actor.id}/avatar-${randomUUID()}${ext}`,
      body: file.buffer,
      contentType: validated.mimeType,
      cacheControl: 'public, max-age=300',
    });
    let previousKey: string | null = existing.avatar_r2_key;
    try {
      const updated = await this.db.transaction(async (tx) => {
        const locked = await this.repo.teacherProfile(tx, actor.id, true);
        previousKey = locked.avatar_r2_key;
        const saved = await this.repo.updateTeacherAvatarKey(tx, actor.id, stored.key);
        await appendAudit(
          tx,
          actor,
          'teacher_profile.avatar_updated',
          'teacher_profile',
          actor.id,
          {
            previous_version: locked.version,
            version: saved.version,
          },
        );
        return saved;
      });
      if (previousKey && previousKey !== stored.key) {
        await this.storage.deleteObject(previousKey).catch(() => undefined);
      }
      return updated;
    } catch (error) {
      await this.storage.deleteObject(stored.key).catch(() => undefined);
      throw error;
    }
  }
  async myTeacherAvatar(actor: Actor) {
    requireRole(actor, 'teacher');
    if (!this.storage || !this.storage.isEnabled()) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const key = await this.repo.teacherAvatarKey(this.db, actor.id, { requirePublic: false });
    return this.storage.getObject(key);
  }
  async adminTeacherAvatar(actor: Actor, teacherId: string) {
    requireAnyPermission(actor, 'users.view', 'users.manage', 'academics.view', 'academics.manage');
    if (!this.storage || !this.storage.isEnabled()) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const key = await this.repo.teacherAvatarKey(this.db, teacherId, { requirePublic: false });
    return this.storage.getObject(key);
  }
  approveOrRejectTeacherProfile(
    actor: Actor,
    teacherId: string,
    input: z.infer<typeof adminTeacherProfileApprovalInput>,
  ) {
    requirePermission(actor, 'academics.manage');
    const now = this.clock?.now() ?? new Date();
    return this.db.transaction(async (tx) => {
      const row = await this.repo.adminTeacherProfile(tx, teacherId, true);
      checkVersion(row.version, input.version);
      if (row.profile_review_status !== 'pending_review' || !row.pending_profile_json) {
        throw new AppError(
          409,
          'NO_PENDING_PROFILE_REVIEW',
          'Giáo viên hiện không có thay đổi hồ sơ nào đang chờ duyệt.',
        );
      }
      const updated = await this.repo.resolveTeacherProfileReview(tx, teacherId, {
        decision: input.decision,
        reason: input.reason,
        pending: row.pending_profile_json,
      });
      const action =
        input.decision === 'approve' ? 'teacher_profile.approved' : 'teacher_profile.rejected';
      await appendAudit(tx, actor, action, 'teacher_profile', teacherId, {
        previous_version: row.version,
        version: updated.version,
        status: updated.profile_review_status,
        ...(input.reason ? { reason: input.reason } : {}),
      });
      await deliverNotificationAndEmail(tx, {
        userId: teacherId,
        dedupeKey: `teacher_profile:review:${teacherId}:${updated.version}`,
        title:
          input.decision === 'approve'
            ? 'Hồ sơ giáo viên đã được duyệt'
            : 'Yêu cầu cập nhật hồ sơ giáo viên bị từ chối',
        body:
          input.decision === 'approve'
            ? 'Thông tin hồ sơ công khai của bạn đã được quản trị phê duyệt và áp dụng.'
            : `Cập nhật hồ sơ của bạn chưa được duyệt${input.reason ? `: ${input.reason}` : '.'}`,
        now,
        templateKey: 'teacher_profile_reviewed',
        category: 'learning',
        actionUrl: '/teacher/thong-tin',
        payload: {
          decision: input.decision,
          ...(input.reason ? { reason: input.reason } : {}),
        },
      });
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
  async teachers(
    actor: Actor,
    input: {
      limit: number;
      cursor?: string | undefined;
      first_purchase?: 'true' | undefined;
      duration_minutes?: number | undefined;
    },
  ) {
    const requireDefaultMeetingUrl =
      Boolean(input.first_purchase) &&
      (this.config?.env.MEETING_LINK_PROVIDER ?? 'manual') === 'manual';
    const isAdmin = isAdminWithAnyPermission(
      actor,
      'academics.view',
      'academics.manage',
      'scheduling.view',
      'scheduling.manage',
      'users.view',
      'users.manage',
    );
    const viewerStudentId = !isAdmin && actor.roles.includes('student') ? actor.id : null;
    const page = await this.repo.teachers({
      ...input,
      requireDefaultMeetingUrl,
      requireApprovedPublicOrMentor: !isAdmin,
      viewerStudentId,
    });
    if (!input.first_purchase || page.items.length === 0) {
      return page;
    }
    const now = this.clock?.now() ?? new Date();
    const policyConfig = await this.platformSettings?.getSchedulingPolicy();
    const { earliest, latest } = bookingWindow(now, policyConfig);
    const durationMinutes = input.duration_minutes ?? 60;
    const to = new Date(latest.getTime() + durationMinutes * MINUTE_MS);
    const enriched = await Promise.all(
      page.items.map(async (row) => {
        const slots = await this.availability.slots(
          this.db,
          viewerStudentId,
          row.id,
          earliest,
          to,
          earliest,
          latest,
          null,
          durationMinutes,
          !isAdmin,
        );
        const firstSlot = slots[0];
        return {
          ...row,
          upcoming_slots_count: slots.length,
          next_slot_at: firstSlot ? new Date(firstSlot.starts_at).toISOString() : null,
        };
      }),
    );
    return { ...page, items: enriched };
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
