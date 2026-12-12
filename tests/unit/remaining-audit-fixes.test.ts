import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { EnrollmentChangesService } from '../../apps/api/src/modules/academics/enrollment-changes.service';
import type { AcademicsRepository } from '../../apps/api/src/modules/academics/academics.repository';
import {
  requireFirstPurchaseSlots,
  requireFirstPurchaseTeacher,
} from '../../apps/api/src/modules/academics/first-purchase.policy';
import { TicketsService } from '../../apps/api/src/modules/messaging/tickets.service';
import type { TicketsRepository } from '../../apps/api/src/modules/messaging/tickets.repository';
import { renderOutboxEmailContent } from '../../apps/api/src/modules/notifications/notification-email';
import {
  sendLowFitAlerts,
  sendLowQualityAlerts,
} from '../../apps/api/src/modules/notifications/notifications.public';
import type { AvailabilityRepository } from '../../apps/api/src/modules/scheduling/availability.repository';
import type { Stage3PreLessonTrigger } from '../../apps/api/src/modules/scheduling/booking.service';
import type { LessonRepository } from '../../apps/api/src/modules/scheduling/lesson.repository';
import { LessonStateService } from '../../apps/api/src/modules/scheduling/lesson-state.service';
import { RescheduleService } from '../../apps/api/src/modules/scheduling/reschedule.service';
import { SubstitutesService } from '../../apps/api/src/modules/scheduling/substitutes.service';
import type { Lesson } from '../../apps/api/src/modules/scheduling/scheduling.public';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import type { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import type { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { LessonNotesService } from '../../apps/api/src/modules/learning/application/lesson-notes.service';

class FixedClock extends Clock {
  instant = new Date('2026-12-12T08:00:00.000Z');
  override now(): Date {
    return new Date(this.instant.getTime());
  }
}

function makeActor(
  role: 'student' | 'teacher' | 'admin',
  permissions: Actor['permissions'] = [],
  id = randomUUID(),
): Actor {
  return {
    id,
    session_id: randomUUID(),
    display_name: `Test ${role}`,
    email: `${role}@example.invalid`,
    roles: [role],
    permissions: [...permissions],
    must_change_password: false,
    csrf_token_hash: 'h',
  };
}

test('Fix 1: requireFirstPurchaseTeacher blocks unlisted teachers for non-mentee students while preserving existing-mentor continuity and meeting-URL order', async () => {
  const studentId = randomUUID();
  const teacherId = randomUUID();

  // Case 1: Unlisted approved teacher with meeting URL -> rejected 409 TEACHER_UNAVAILABLE for non-mentee student
  const unlistedNoEnrollmentSql: SqlClient = {
    query: async <T extends object>(sql: string) => {
      if (sql.includes('FROM users u JOIN teacher_profiles p')) {
        return {
          rows: [
            {
              default_meeting_url: 'https://meet.google.com/abc-defg-hij',
              is_listed_publicly: false,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM enrollments')) {
        return { rows: [] as T[], rowCount: 0 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  await assert.rejects(
    () =>
      requireFirstPurchaseTeacher(unlistedNoEnrollmentSql, teacherId, false, false, {
        requirePublicOrExistingMentorForStudentId: studentId,
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'TEACHER_UNAVAILABLE',
  );

  // Case 2: Same unlisted teacher IS allowed if student already has an active/paused enrollment with them
  const unlistedExistingMentorSql: SqlClient = {
    query: async <T extends object>(sql: string) => {
      if (sql.includes('FROM users u JOIN teacher_profiles p')) {
        return {
          rows: [
            {
              default_meeting_url: 'https://meet.google.com/abc-defg-hij',
              is_listed_publicly: false,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM enrollments')) {
        return { rows: [{ '?column?': 1 }] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  await requireFirstPurchaseTeacher(unlistedExistingMentorSql, teacherId, false, false, {
    requirePublicOrExistingMentorForStudentId: studentId,
  });

  // Case 3: Missing meeting URL still returns FIRST_LESSON_MEETING_REQUIRED before public-listing check
  const missingRoomSql: SqlClient = {
    query: async <T extends object>(sql: string) => {
      if (sql.includes('FROM users u JOIN teacher_profiles p')) {
        return {
          rows: [{ default_meeting_url: null, is_listed_publicly: false }] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  await assert.rejects(
    () =>
      requireFirstPurchaseTeacher(missingRoomSql, teacherId, false, false, {
        requirePublicOrExistingMentorForStudentId: studentId,
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'FIRST_LESSON_MEETING_REQUIRED',
  );

  // Case 4: Admin override (no studentId option) allows unlisted approved teacher
  await requireFirstPurchaseTeacher(unlistedNoEnrollmentSql, teacherId, false, false);
});

test('Fix 1: requireFirstPurchaseSlots forwards requireApprovedPublicOrMentor flag to AvailabilityRepository.slots', async () => {
  let receivedFlag: boolean | undefined;
  const fakeAvailability = {
    slots: async (
      _sql: SqlClient,
      _studentId: string | null,
      teacherId: string,
      _from: Date,
      _to: Date,
      _earliest: Date,
      _latest: Date,
      _rescheduleId: string | null,
      _duration: number,
      requireApprovedPublicOrMentor?: boolean,
    ) => {
      receivedFlag = requireApprovedPublicOrMentor;
      return [
        {
          availability_id: randomUUID(),
          teacher_id: teacherId,
          starts_at: new Date('2026-12-13T10:00:00.000Z'),
          ends_at: new Date('2026-12-13T11:00:00.000Z'),
        },
      ];
    },
  } as unknown as AvailabilityRepository;

  await requireFirstPurchaseSlots(
    { query: async () => ({ rows: [], rowCount: 0 }) },
    fakeAvailability,
    randomUUID(),
    randomUUID(),
    new Date('2026-12-12T08:00:00.000Z'),
    60,
    undefined,
    true,
  );
  assert.equal(receivedFlag, true);
});

test('Fix 1: EnrollmentChangesService.create(change_mentor) enforces approved + publicly listed teacher', async () => {
  const student = makeActor('student');
  const enrollmentId = randomUUID();
  const currentMentorId = randomUUID();
  const unlistedMentorId = randomUUID();
  const executedSql: string[] = [];

  const tx = {
    query: async <T extends object>(sql: string) => {
      executedSql.push(sql);
      if (sql.includes('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE')) {
        return { rows: [{ id: enrollmentId }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('FROM enrollments e WHERE e.id=$1')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: student.id,
              mentor_id: currentMentorId,
              course_id: randomUUID(),
              course_title_snapshot: 'Giao tiếp 1-1',
              status: 'active',
              version: 1,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('p.is_listed_publicly = TRUE')) {
        return { rows: [] as T[], rowCount: 0 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  } as unknown as Transaction;

  const idem = {
    execute: async <T>(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _input: unknown,
      fn: (t: Transaction) => Promise<{ status: number; body: T }>,
    ) => fn(tx),
  } as unknown as Idempotency;

  const service = new EnrollmentChangesService(
    {} as Database,
    new FixedClock(),
    idem,
    {} as Pagination,
    {} as AcademicsRepository,
    {} as AvailabilityRepository,
  );

  await assert.rejects(
    () =>
      service.create(
        student,
        enrollmentId,
        {
          kind: 'change_mentor',
          requested_mentor_id: unlistedMentorId,
          reason: 'Muốn đổi giáo viên',
        },
        randomUUID(),
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'TEACHER_UNAVAILABLE',
  );
  assert.ok(
    executedSql.some(
      (sql) =>
        sql.includes("p.profile_review_status = 'approved'") &&
        sql.includes('p.is_listed_publicly = TRUE'),
    ),
    'Expected SQL check for approved & publicly listed teacher',
  );
});

test('Fix 2: SubstitutesService.approve cancels both reminder and preclass_15m notifications for old teacher and emits role-prefixed action_urls', async () => {
  const admin = makeActor('admin', ['scheduling.manage']);
  const requestId = randomUUID();
  const lessonId = randomUUID();
  const studentId = randomUUID();
  const oldTeacherId = randomUUID();
  const candidateTeacherId = randomUUID();
  const newAvailabilityId = randomUUID();
  const startsAt = '2026-12-13T10:00:00.000Z';
  const endsAt = '2026-12-13T11:00:00.000Z';
  const queries: Array<{ sql: string; values: readonly unknown[] }> = [];

  const tx = {
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      queries.push({ sql, values });
      if (sql.includes('FROM lesson_substitute_requests') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: requestId,
              lesson_id: lessonId,
              requested_by_teacher_id: oldTeacherId,
              candidate_teacher_id: candidateTeacherId,
              status: 'accepted_by_teacher',
              version: 2,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM lesson_details') && sql.includes('WHERE')) {
        if (sql.includes('SELECT 1 FROM lesson_details')) {
          return { rows: [] as T[], rowCount: 0 };
        }
        return {
          rows: [
            {
              id: lessonId,
              enrollment_id: randomUUID(),
              student_id: studentId,
              teacher_id: oldTeacherId,
              availability_id: newAvailabilityId,
              starts_at: startsAt,
              ends_at: endsAt,
              status: 'scheduled',
              version: 1,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM teacher_profiles WHERE user_id = $1')) {
        return {
          rows: [{ default_meeting_url: 'https://meet.google.com/sub-room-123' }] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM lesson_substitute_requests r')) {
        return {
          rows: [
            {
              id: requestId,
              lesson_id: lessonId,
              enrollment_id: randomUUID(),
              lesson_starts_at: startsAt,
              lesson_ends_at: endsAt,
              student_display_name: 'Học viên A',
              course_title: 'Giao tiếp 1-1',
              requested_by_teacher_id: oldTeacherId,
              requested_by_teacher_name: 'Cô Mai',
              candidate_teacher_id: candidateTeacherId,
              candidate_teacher_name: 'Thầy Khôi',
              reason: 'Bận đột xuất',
              status: 'approved',
              review_note: null,
              approved_by: admin.id,
              reviewed_at: '2026-12-12T08:00:00.000Z',
              version: 3,
              created_at: '2026-12-12T07:00:00.000Z',
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT COALESCE(')) {
        return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO notifications')) {
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('SELECT email FROM users')) {
        return { rows: [{ email: 'user@example.invalid' }] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 1 };
    },
  } as unknown as Transaction;

  const idem = {
    execute: async <T>(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _input: unknown,
      fn: (t: Transaction) => Promise<{ status: number; body: T }>,
    ) => fn(tx),
  } as unknown as Idempotency;

  const lessonsRepo = {
    activeUserWithRole: async () => true,
    reference: async () => ({
      id: lessonId,
      enrollment_id: randomUUID(),
      availability_id: newAvailabilityId,
    }),
    checkTeacherBufferAndDailyCap: async () => undefined,
    teacherDefaultMeetingUrl: async () => 'https://meet.google.com/sub-room-123',
    providerEventId: async () => null,
    find: async () =>
      ({
        id: lessonId,
        enrollment_id: randomUUID(),
        student_id: studentId,
        teacher_id: candidateTeacherId,
        starts_at: startsAt,
        ends_at: endsAt,
        status: 'scheduled',
        version: 2,
      }) as unknown as Lesson,
  } as unknown as LessonRepository;

  const availRepo = {
    lock: async () => ({ id: newAvailabilityId, teacher_id: oldTeacherId }),
  } as unknown as AvailabilityRepository;

  const service = new SubstitutesService(
    {} as Database,
    new FixedClock(),
    {} as Pagination,
    availRepo,
    lessonsRepo,
    idem,
  );

  await service.approve(admin, requestId, { version: 2 }, randomUUID());

  const cancelNotifQuery = queries.find(
    (q) => q.sql.includes('UPDATE notifications') && q.sql.includes("status = 'cancelled'"),
  );
  assert.ok(cancelNotifQuery, 'Expected cancellation query for old teacher reminders');
  assert.ok(
    cancelNotifQuery.values.includes(`lesson:${lessonId}:reminder:%`),
    'Must cancel standard reminder pattern',
  );
  assert.ok(
    cancelNotifQuery.values.includes(`lesson:${lessonId}:preclass_15m:%`),
    'Must cancel T-15m preclass reminder pattern',
  );

  const insertedUrls = queries
    .filter(
      (q) =>
        q.sql.includes('INSERT INTO notifications') &&
        typeof q.values[3] === 'string' &&
        q.values[3].startsWith(`substitute_request:${requestId}:approved:`),
    )
    .map((q) => q.values[7]);
  assert.ok(insertedUrls.includes(`/student/lich-hoc/${lessonId}`));
  assert.ok(insertedUrls.includes(`/teacher/buoi-hoc/${lessonId}`));
});

test('Fix 3: RescheduleService relinks curriculum_lessons & stage_3_pre_lesson packages and triggers Stage 3 only when none existed', async () => {
  async function runRescheduleCase(hasExistingStage3Package: boolean) {
    const student = makeActor('student');
    const oldLessonId = randomUUID();
    const newLessonId = randomUUID();
    const enrollmentId = randomUUID();
    const teacherId = randomUUID();
    const availabilityId = randomUUID();
    const oldStartsAt = '2026-12-14T10:00:00.000Z';
    const newStartsAt = '2026-12-15T10:00:00.000Z';
    const newEndsAt = '2026-12-15T11:00:00.000Z';
    const queries: Array<{ sql: string; values: readonly unknown[] }> = [];
    const triggeredIds: string[] = [];

    const tx = {
      query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
        queries.push({ sql, values });
        if (sql.includes('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE')) {
          return { rows: [{ id: enrollmentId }] as unknown as T[], rowCount: 1 };
        }
        if (sql.includes('FROM enrollments e WHERE e.id=$1')) {
          return {
            rows: [
              {
                id: enrollmentId,
                student_id: student.id,
                mentor_id: teacherId,
                course_id: randomUUID(),
                status: 'active',
                onboarding_status: 'ready',
              },
            ] as unknown as T[],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM lesson_details') && sql.includes('WHERE')) {
          return { rows: [oldLesson] as unknown as T[], rowCount: 1 };
        }
        if (sql.includes('SELECT lesson_duration_minutes FROM courses')) {
          return { rows: [{ lesson_duration_minutes: 60 }] as unknown as T[], rowCount: 1 };
        }
        if (sql.includes('FROM enrollment_requests r')) {
          return { rows: [] as T[], rowCount: 0 };
        }
        if (sql.includes('FROM teacher_profiles')) {
          return {
            rows: [
              { default_meeting_url: 'https://meet.google.com/abc-defg-hij' },
            ] as unknown as T[],
            rowCount: 1,
          };
        }
        if (
          sql.includes('UPDATE learning_packages') &&
          sql.includes("stage = 'stage_3_pre_lesson'")
        ) {
          return hasExistingStage3Package
            ? { rows: [{ id: randomUUID() }] as unknown as T[], rowCount: 1 }
            : { rows: [] as T[], rowCount: 0 };
        }
        if (sql.includes('SELECT COALESCE(')) {
          return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }] as unknown as T[], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO notifications')) {
          return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
        }
        if (sql.includes('SELECT email FROM users')) {
          return { rows: [{ email: 'u@example.invalid' }] as unknown as T[], rowCount: 1 };
        }
        if (sql.includes('FROM credit_movements') || sql.includes('FROM payment_credit_lots')) {
          return {
            rows: [{ available: 2, reserved: 1, consumed: 0 }] as unknown as T[],
            rowCount: 1,
          };
        }
        return { rows: [] as T[], rowCount: 1 };
      },
    } as unknown as Transaction;

    const idem = {
      execute: async <T>(
        _actor: Actor,
        _scope: string,
        _key: unknown,
        _input: unknown,
        fn: (t: Transaction) => Promise<{ status: number; body: T }>,
      ) => fn(tx),
    } as unknown as Idempotency;

    const availRepo = {
      lock: async () => ({
        id: availabilityId,
        teacher_id: teacherId,
        starts_at: '2026-12-15T09:00:00.000Z',
        ends_at: '2026-12-15T12:00:00.000Z',
      }),
    } as unknown as AvailabilityRepository;

    const oldLesson = {
      id: oldLessonId,
      enrollment_id: enrollmentId,
      student_id: student.id,
      teacher_id: teacherId,
      availability_id: randomUUID(),
      starts_at: oldStartsAt,
      ends_at: '2026-12-14T11:00:00.000Z',
      duration_minutes: 60,
      status: 'scheduled',
      lesson_kind: 'regular',
      meeting_url: 'https://meet.google.com/abc-defg-hij',
      reschedule_count: 0,
      version: 1,
    };

    const lessonsRepo = {
      reference: async () => ({
        id: oldLessonId,
        enrollment_id: enrollmentId,
        availability_id: oldLesson.availability_id,
      }),
      activeUserWithRole: async () => true,
      isBookableTeacher: async () => true,
      teacherBufferMinutes: async () => 0,
      teacherDefaultMeetingUrl: async () => 'https://meet.google.com/abc-defg-hij',
      lock: async () => oldLesson,
      providerEventId: async () => null,
      checkTeacherBufferAndDailyCap: async () => undefined,
      cancel: async () => ({ ...oldLesson, status: 'cancelled', version: 2 }),
      create: async () => ({ id: newLessonId }),
      find: async () => ({
        ...oldLesson,
        id: newLessonId,
        availability_id: availabilityId,
        starts_at: newStartsAt,
        ends_at: newEndsAt,
        reschedule_count: 1,
      }),
    } as unknown as LessonRepository;

    const stage3Trigger: Stage3PreLessonTrigger = {
      triggerStage3PreLesson: async (id: string) => {
        triggeredIds.push(id);
      },
    };

    const service = new RescheduleService(
      idem,
      new FixedClock(),
      availRepo,
      lessonsRepo,
      undefined,
      undefined,
      undefined,
      undefined,
      stage3Trigger,
    );

    await service.reschedule(
      student,
      oldLessonId,
      {
        availability_id: availabilityId,
        starts_at: newStartsAt,
        reason: 'Đổi sang hôm sau',
        version: 1,
      },
      randomUUID(),
    );

    const clUpdate = queries.find(
      (q) => q.sql.includes('UPDATE curriculum_lessons') && q.sql.includes('booked_lesson_id = $2'),
    );
    assert.ok(clUpdate, 'Expected curriculum_lessons re-link query');
    assert.equal(clUpdate.values[0], oldLessonId);
    assert.equal(clUpdate.values[1], newLessonId);

    const lpUpdate = queries.find(
      (q) =>
        q.sql.includes('UPDATE learning_packages') &&
        q.sql.includes("stage = 'stage_3_pre_lesson'"),
    );
    assert.ok(lpUpdate, 'Expected learning_packages Stage 3 re-link query');
    assert.equal(lpUpdate.values[0], oldLessonId);
    assert.equal(lpUpdate.values[1], newLessonId);

    if (hasExistingStage3Package) {
      assert.deepEqual(triggeredIds, [], 'Must NOT re-trigger Stage 3 when package was relinked');
    } else {
      assert.deepEqual(
        triggeredIds,
        [newLessonId],
        'Must trigger Stage 3 after commit when no active Stage 3 package existed',
      );
    }
  }

  await runRescheduleCase(true);
  await runRescheduleCase(false);
});

test('Fix 3: LessonStateService.cancel unbinds non-delivered curriculum_lessons.booked_lesson_id', async () => {
  const student = makeActor('student');
  const lessonId = randomUUID();
  const enrollmentId = randomUUID();
  const teacherId = randomUUID();
  const queries: Array<{ sql: string; values: readonly unknown[] }> = [];

  const tx = {
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      queries.push({ sql, values });
      if (sql.includes('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE')) {
        return { rows: [{ id: enrollmentId }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('FROM lesson_details') && sql.includes('WHERE')) {
        return { rows: [lessonRow] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('SELECT COALESCE(')) {
        return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO notifications')) {
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('SELECT email FROM users')) {
        return { rows: [{ email: 't@example.invalid' }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('FROM credit_movements') || sql.includes('FROM payment_credit_lots')) {
        return {
          rows: [{ available: 1, reserved: 0, consumed: 0 }] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 1 };
    },
  } as unknown as Transaction;

  const idem = {
    execute: async <T>(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _input: unknown,
      fn: (t: Transaction) => Promise<{ status: number; body: T }>,
    ) => fn(tx),
  } as unknown as Idempotency;

  const lessonRow = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: student.id,
    teacher_id: teacherId,
    availability_id: randomUUID(),
    starts_at: '2026-12-15T10:00:00.000Z',
    ends_at: '2026-12-15T11:00:00.000Z',
    status: 'scheduled',
    version: 1,
  };

  const lessonsRepo = {
    reference: async () => ({
      id: lessonId,
      enrollment_id: enrollmentId,
      availability_id: lessonRow.availability_id,
    }),
    lock: async () => lessonRow,
    providerEventId: async () => null,
    cancel: async () => ({ ...lessonRow, status: 'cancelled', version: 2 }),
  } as unknown as LessonRepository;

  const availRepo = {
    lock: async () => ({ id: lessonRow.availability_id, teacher_id: teacherId }),
  } as unknown as AvailabilityRepository;

  const service = new LessonStateService(
    {} as Database,
    idem,
    new FixedClock(),
    { env: { MEETING_LINK_PROVIDER: 'manual' } } as unknown as AppConfig,
    availRepo,
    lessonsRepo,
    {} as LessonNotesService,
  );
  await service.cancel(
    student,
    lessonId,
    { reason: 'Bận việc gia đình', version: 1, accept_late_charge: false },
    randomUUID(),
  );

  const unbindQuery = queries.find(
    (q) =>
      q.sql.includes('UPDATE curriculum_lessons') && q.sql.includes('SET booked_lesson_id = NULL'),
  );
  assert.ok(unbindQuery, 'Expected curriculum_lessons unbind query on cancellation');
  assert.equal(unbindQuery.values[0], lessonId);
});

test('Fix 4: TicketsService.patch localizes ticket status to Vietnamese and sets role-prefixed action_url', async () => {
  const admin = makeActor('admin', ['support.manage']);
  const requesterId = randomUUID();
  const ticketId = randomUUID();
  const insertedNotifications: Array<{ body: string; actionUrl: unknown; entityType: unknown }> =
    [];

  const tx = {
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('INSERT INTO notifications')) {
        insertedNotifications.push({
          body: String(values[5]),
          actionUrl: values[7],
          entityType: values[8],
        });
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 1 };
    },
  } as unknown as Transaction;

  const db = {
    transaction: async <T>(fn: (t: Transaction) => Promise<T>) => fn(tx),
  } as unknown as Database;

  let callCount = 0;
  const repo = {
    findTicketSummary: async () => {
      callCount += 1;
      return {
        id: ticketId,
        ticket_code: 'FD-1001',
        requester_id: requesterId,
        requester_name: 'Học viên A',
        requester_role: 'student' as const,
        category: 'scheduling' as const,
        enrollment_id: null,
        lesson_id: null,
        subject: 'Nhờ xếp lịch học thử',
        status: callCount === 1 ? ('open' as const) : ('in_progress' as const),
        priority: 'normal' as const,
        assigned_to: null,
        assigned_to_name: null,
        sla_due_at: '2026-12-13T08:00:00.000Z',
        version: callCount === 1 ? 1 : 2,
        created_at: '2026-12-12T07:00:00.000Z',
        updated_at: '2026-12-12T08:00:00.000Z',
        message_count: 1,
        last_message_at: null,
      };
    },
    updateTicket: async () => undefined,
    listMessages: async () => [],
  } as unknown as TicketsRepository;

  const service = new TicketsService(db, new FixedClock(), {} as Idempotency, repo);
  await service.patch(admin, ticketId, { status: 'in_progress', version: 1 });

  assert.equal(insertedNotifications.length, 1);
  const firstNotif = insertedNotifications[0];
  assert.ok(firstNotif);
  assert.match(firstNotif.body, /Đang xử lý/);
  assert.equal(firstNotif.body.includes('in_progress'), false);
  assert.equal(firstNotif.actionUrl, '/student/ho-tro');
  assert.equal(firstNotif.entityType, 'ticket');
});

test('Fix 5: sendLowFitAlerts & sendLowQualityAlerts scope admin notifications by permissions and set /admin/buoi-hoc/:id', async () => {
  const adminId = randomUUID();
  const lessonId = randomUUID();
  const queries: Array<{ sql: string; values: readonly unknown[] }> = [];

  const tx: SqlClient = {
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      queries.push({ sql, values });
      if (sql.includes('FROM users u') && sql.includes('admin_role_permissions')) {
        return { rows: [{ id: adminId }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO notifications')) {
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const lesson = { id: lessonId } as Lesson;
  const now = new Date('2026-12-12T08:00:00.000Z');
  await sendLowFitAlerts(tx, lesson, 2, now);
  await sendLowQualityAlerts(tx, lesson, { satisfaction: 1, contentFit: 2 }, now);

  const permQueries = queries.filter((q) => q.sql.includes('admin_role_permissions'));
  assert.equal(permQueries.length, 2, 'Both quality alerts must filter admins by RBAC permissions');
  for (const pq of permQueries) {
    assert.deepEqual(pq.values[0], ['quality.view', 'scheduling.view', 'scheduling.manage']);
  }

  const notifInserts = queries.filter((q) => q.sql.includes('INSERT INTO notifications'));
  assert.equal(notifInserts.length, 2);
  for (const ins of notifInserts) {
    assert.equal(ins.values[7], `/admin/buoi-hoc/${lessonId}`);
    assert.equal(ins.values[8], 'lesson');
  }
});

test('Fix 5: renderOutboxEmailContent resolves relative action_url against appOrigin and keeps unsafe URLs non-clickable', () => {
  const withOrigin = renderOutboxEmailContent(
    'lesson.booked',
    'Buổi học mới',
    {
      title: 'Buổi học mới',
      body: 'Bạn có buổi học mới.',
      action_url: '/student/lich-hoc/123',
    },
    'https://www.fluentduo.tech/',
  );
  assert.ok(withOrigin.text.includes('https://www.fluentduo.tech/student/lich-hoc/123'));
  assert.ok(
    withOrigin.html.includes('href="https://www.fluentduo.tech/student/lich-hoc/123"'),
    `Expected clickable href in HTML: ${withOrigin.html}`,
  );

  // Unsafe javascript: scheme must never produce an anchor href
  const unsafe = renderOutboxEmailContent(
    'lesson.booked',
    'Test',
    {
      title: 'Test',
      body: 'Body',
      action_url: 'javascript:alert(1)',
    },
    'https://www.fluentduo.tech',
  );
  assert.equal(unsafe.html.includes('<a '), false);

  // Backward-compatible without appOrigin
  const withoutOrigin = renderOutboxEmailContent('lesson.booked', 'Buổi học', {
    title: 'Buổi học',
    body: 'Nội dung',
    action_url: '/student/lich-hoc/123',
  });
  assert.ok(withoutOrigin.text.includes('Xem chi tiết: /student/lich-hoc/123'));
  assert.equal(withoutOrigin.html.includes('<a '), false);
});
