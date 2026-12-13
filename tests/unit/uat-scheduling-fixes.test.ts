import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import type { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';

function makeTx(
  queryFn: <T extends object>(
    sql: string,
    params?: readonly unknown[],
  ) => Promise<{ rows: T[]; rowCount: number }>,
): Transaction {
  return {
    query: async <T extends object>(sql: string, params?: readonly unknown[]) => {
      const res = await queryFn<T>(sql, params);
      return { ...res, command: 'SELECT', oid: 0, fields: [] };
    },
  } as unknown as Transaction;
}
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { Pagination } from '../../apps/api/src/shared/database/pagination';
import type { Enrollment } from '../../apps/api/src/modules/academics/academics.public';
import { AcademicsRepository } from '../../apps/api/src/modules/academics/academics.repository';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { EnrollmentRequestsService } from '../../apps/api/src/modules/academics/enrollment-requests.service';
import {
  checkFirstPurchaseBooking,
  requireFirstPurchaseTeacher,
} from '../../apps/api/src/modules/academics/first-purchase.policy';
import type { AvailabilityRepository } from '../../apps/api/src/modules/scheduling/availability.repository';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
import type { LessonRepository } from '../../apps/api/src/modules/scheduling/lesson.repository';
import { RescheduleService } from '../../apps/api/src/modules/scheduling/reschedule.service';
import type { Lesson } from '../../apps/api/src/modules/scheduling/scheduling.public';

class FixedClock extends Clock {
  instant = new Date('2026-12-13T08:00:00.000Z');
  override now(): Date {
    return new Date(this.instant.getTime());
  }
}

function makeActor(id: string, roles: Actor['roles']): Actor {
  return {
    id,
    session_id: randomUUID(),
    display_name: roles.includes('teacher') ? 'Cô Trần Ngọc Mai' : 'Nguyễn Minh An',
    email: `${roles[0] ?? 'user'}@audit.fluentduo.invalid`,
    roles,
    permissions: [],
    must_change_password: false,
    csrf_token_hash: 'h',
  };
}

function makeEnrollment(overrides: Partial<Enrollment> = {}): Enrollment {
  return {
    id: randomUUID(),
    student_id: randomUUID(),
    mentor_id: randomUUID(),
    course_id: randomUUID(),
    course_title_snapshot: 'Tiếng Anh Giao Tiếp 1–1',
    package_units_snapshot: 12,
    agreed_price_vnd: 3_600_000,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

test('UAT-02: AcademicsRepository.teachers and AcademicsService.teachers do not gate first_purchase listing on default_meeting_url', async () => {
  const seenParams: unknown[][] = [];
  const fakeDb = {
    query: async <T extends object>(_sql: string, params?: unknown[]) => {
      seenParams.push(params ?? []);
      return { rows: [] as T[], rowCount: 0 };
    },
  } as unknown as Database;
  const fakePages = {
    read: () => null,
    page: <T>(rows: T[]) => ({ items: rows, next_cursor: null }),
  } as unknown as Pagination;

  const repo = new AcademicsRepository(fakeDb, fakePages);
  await repo.teachers({
    limit: 20,
    first_purchase: 'true',
    requireApprovedPublicOrMentor: true,
    viewerStudentId: randomUUID(),
  });
  assert.equal(seenParams.length, 1);
  // $4 is the requireMeetingRoom boolean parameter in AcademicsRepository.teachers
  assert.equal(seenParams[0]?.[3], false);

  let capturedRequireMeetingUrl: boolean | undefined;
  const spyRepo = {
    teachers: async (input: { requireDefaultMeetingUrl?: boolean | undefined }) => {
      capturedRequireMeetingUrl = input.requireDefaultMeetingUrl;
      return { items: [], next_cursor: null };
    },
  } as unknown as AcademicsRepository;

  const service = new AcademicsService(
    fakeDb,
    spyRepo,
    undefined,
    { env: { MEETING_LINK_PROVIDER: 'manual' } } as AppConfig,
    new FixedClock(),
  );
  await service.teachers(makeActor(randomUUID(), ['student']), {
    limit: 20,
    first_purchase: 'true',
    duration_minutes: 60,
  });
  assert.equal(capturedRequireMeetingUrl, false);
});

test('UAT-02: requireFirstPurchaseTeacher and checkFirstPurchaseBooking treat default_meeting_url as optional backup link', async () => {
  const teacherId = randomUUID();
  const studentId = randomUUID();
  const enrollment = makeEnrollment({ student_id: studentId, mentor_id: teacherId });

  const publicTeacherNoUrlSql: SqlClient = {
    query: async <T extends object>(sql: string) => {
      if (sql.includes('FROM users u JOIN teacher_profiles p')) {
        return {
          rows: [{ default_meeting_url: null, is_listed_publicly: true }] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  // Approved public teacher with NULL default_meeting_url is eligible in manual mode
  await assert.doesNotReject(() =>
    requireFirstPurchaseTeacher(publicTeacherNoUrlSql, teacherId, false, false, {
      requirePublicOrExistingMentorForStudentId: studentId,
    }),
  );

  // Unlisted teacher with NULL default_meeting_url is still blocked for non-mentee students
  const unlistedNoUrlSql: SqlClient = {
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
      requireFirstPurchaseTeacher(unlistedNoUrlSql, teacherId, false, false, {
        requirePublicOrExistingMentorForStudentId: studentId,
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'TEACHER_UNAVAILABLE',
  );

  // First-purchase booking succeeds with NULL meetingUrl (built-in WebRTC classroom)
  assert.doesNotThrow(() =>
    checkFirstPurchaseBooking(
      { mentor_required: true, paid: true },
      enrollment,
      teacherId,
      null,
      false,
    ),
  );

  // Mentor and payment invariants remain enforced
  assert.throws(
    () =>
      checkFirstPurchaseBooking(
        { mentor_required: true, paid: true },
        enrollment,
        randomUUID(),
        null,
        false,
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'FIRST_LESSON_REQUIRES_MENTOR',
  );
  assert.throws(
    () =>
      checkFirstPurchaseBooking(
        { mentor_required: true, paid: false },
        enrollment,
        teacherId,
        null,
        false,
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'INSUFFICIENT_CREDITS',
  );
});

test('UAT-02: patchTeacherProfile allows clearing optional default_meeting_url while still validating non-null URLs', async () => {
  const teacherId = randomUUID();
  const teacherActor = makeActor(teacherId, ['teacher']);
  let savedDefaultUrl: string | null = 'https://meet.google.com/abc-defg-hij';

  const tx = makeTx(async <T extends object>(sql: string) => {
    if (sql.includes('FROM enrollment_requests r JOIN enrollments e')) {
      // Simulate an active unpaid first-purchase enrollment; clearing backup link must still succeed.
      return { rows: [{ '?column?': 1 }] as unknown as T[], rowCount: 1 };
    }
    return { rows: [] as T[], rowCount: 0 };
  });
  const fakeDb = {
    transaction: async <T>(fn: (client: Transaction) => Promise<T>) => fn(tx),
  } as unknown as Database;

  const baseProfile = {
    user_id: teacherId,
    display_name: 'Cô Trần Ngọc Mai',
    bio: 'IELTS',
    headline: null,
    specialties: 'Speaking',
    experience_years: 5,
    languages: ['vi', 'en'],
    intro_video_url: null,
    certifications: [],
    avatar_r2_key: null,
    avatar_url: null,
    is_listed_publicly: true,
    pending_profile_json: null,
    profile_review_status: 'approved' as const,
    profile_review_note: null,
    avg_rating: null,
    review_count: 0,
    timezone: 'Asia/Ho_Chi_Minh',
    buffer_minutes: 0,
    max_lessons_per_day: null,
    default_meeting_url: savedDefaultUrl,
    version: 1,
  };

  const fakeRepo = {
    teacherProfile: async () => ({ ...baseProfile, default_meeting_url: savedDefaultUrl }),
    updateTeacherProfile: async (
      _tx: SqlClient,
      _id: string,
      input: { defaultMeetingUrl: string | null },
    ) => {
      savedDefaultUrl = input.defaultMeetingUrl;
      return { ...baseProfile, default_meeting_url: savedDefaultUrl, version: 2 };
    },
  } as unknown as AcademicsRepository;

  const service = new AcademicsService(
    fakeDb,
    fakeRepo,
    undefined,
    {
      env: {
        MEETING_LINK_PROVIDER: 'manual',
        MEETING_HOSTS: 'meet.google.com,zoom.us',
      },
    } as AppConfig,
    new FixedClock(),
  );

  // Clearing backup URL to null must succeed even with pending first-purchase enrollments
  const cleared = await service.patchTeacherProfile(teacherActor, {
    default_meeting_url: null,
    version: 1,
  });
  assert.equal(cleared.default_meeting_url, null);

  // Providing an invalid / disallowed URL must still fail validation
  await assert.rejects(
    () =>
      service.patchTeacherProfile(teacherActor, {
        default_meeting_url: 'https://evil.example/room',
        version: 1,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_MEETING_URL',
  );
});

test('UAT-02: BookingService.options and EnrollmentRequestsService.submit allow teachers without default_meeting_url', async () => {
  const studentId = randomUUID();
  const teacherId = randomUUID();
  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  const studentActor = makeActor(studentId, ['student']);
  const enrollment = makeEnrollment({
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
    course_id: courseId,
  });

  // 1. BookingService.options must not block with FIRST_LESSON_MEETING_REQUIRED when default_meeting_url is null
  const optionsTx = makeTx(async <T extends object>(sql: string) => {
    if (sql.includes('FROM enrollments e WHERE e.id=$1')) {
      return { rows: [enrollment] as unknown as T[], rowCount: 1 };
    }
    if (sql.includes('FROM credit_entries')) {
      return {
        rows: [{ available: 6, reserved: 0, consumed: 0 }] as unknown as T[],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM enrollment_requests r WHERE r.enrollment_id=$1')) {
      return {
        rows: [{ mentor_required: true, paid: true }] as unknown as T[],
        rowCount: 1,
      };
    }
    return { rows: [] as T[], rowCount: 0 };
  });
  const bookingDb = {
    transaction: async <T>(fn: (client: Transaction) => Promise<T>) => fn(optionsTx),
  } as unknown as Database;
  const fakeLessons = {
    courseDurationForEnrollment: async () => 60,
    activeUserWithRole: async () => true,
    isBookableTeacher: async () => true,
    teacherDefaultMeetingUrl: async () => null,
  } as unknown as LessonRepository;

  const bookingService = new BookingService(
    {} as Idempotency,
    new FixedClock(),
    {} as AvailabilityRepository,
    fakeLessons,
    bookingDb,
  );
  const options = await bookingService.options(studentActor, enrollmentId, teacherId);
  assert.equal(options.single_block, null);
  assert.equal(options.series_block, null);

  // 2. EnrollmentRequestsService.submit allows free trial enrollment with teacher default_meeting_url = null
  const clock = new FixedClock();
  const slotStart = new Date(clock.now().getTime() + 24 * 60 * 60 * 1000);
  const submitTx = makeTx(async <T extends object>(sql: string) => {
    if (sql.includes('FROM student_profiles p JOIN users u')) {
      return { rows: [{ user_id: studentId }] as unknown as T[], rowCount: 1 };
    }
    if (sql.includes('FROM courses WHERE id=$1 AND active=TRUE')) {
      return {
        rows: [
          {
            id: courseId,
            code: 'TRIAL-1V1',
            package_units: 1,
            price_vnd: 0,
            is_trial_eligible: true,
          },
        ] as unknown as T[],
        rowCount: 1,
      };
    }
    if (sql.includes('SELECT lesson_duration_minutes FROM courses')) {
      return { rows: [{ lesson_duration_minutes: 60 }] as unknown as T[], rowCount: 1 };
    }
    if (sql.includes('SELECT p.default_meeting_url') && sql.includes('FROM users u')) {
      return {
        rows: [{ default_meeting_url: null, is_listed_publicly: true }] as unknown as T[],
        rowCount: 1,
      };
    }
    if (sql.includes('AS used')) {
      return { rows: [{ used: false }] as unknown as T[], rowCount: 1 };
    }
    if (sql.includes('FROM enrollment_requests r JOIN users u')) {
      return {
        rows: [
          {
            id: randomUUID(),
            student_id: studentId,
            course_id: courseId,
            mentor_id: teacherId,
            request_kind: 'trial',
            student_name: 'Nguyễn Minh An',
            course_name: 'Học thử 1-1',
            mentor_name: 'Cô Trần Ngọc Mai',
            status: 'approved',
            enrollment_id: enrollmentId,
            reason: null,
            version: 2,
            created_at: clock.now().toISOString(),
          },
        ] as unknown as T[],
        rowCount: 1,
      };
    }
    return { rows: [] as T[], rowCount: 0 };
  });
  const idem = {
    execute: async <T>(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _body: unknown,
      fn: (tx: Transaction) => Promise<{ status: number; body: T }>,
    ) => fn(submitTx),
  } as unknown as Idempotency;
  const fakeAcademicsRepo = {
    createEnrollment: async () => enrollment,
  } as unknown as AcademicsRepository;
  const fakeAvailabilityRepo = {
    slots: async () => [
      {
        availability_id: randomUUID(),
        teacher_id: teacherId,
        starts_at: slotStart,
        ends_at: new Date(slotStart.getTime() + 60 * 60 * 1000),
      },
    ],
  } as unknown as AvailabilityRepository;

  const enrollmentRequests = new EnrollmentRequestsService(
    {} as Database,
    { env: { MEETING_LINK_PROVIDER: 'manual' } } as AppConfig,
    clock,
    idem,
    {} as Pagination,
    fakeAcademicsRepo,
    fakeAvailabilityRepo,
  );
  const res = await enrollmentRequests.submit(
    studentActor,
    { course_id: courseId, mentor_id: teacherId, request_kind: 'trial' },
    randomUUID(),
  );
  assert.equal(res.status, 201);
});

test('UAT-05: RescheduleService.reschedule rejects same-slot reschedule with 422 SAME_SLOT before cancelling or incrementing reschedule_count', async () => {
  const clock = new FixedClock();
  const studentId = randomUUID();
  const teacherId = randomUUID();
  const enrollmentId = randomUUID();
  const availabilityId = randomUUID();
  const lessonId = randomUUID();
  const studentActor = makeActor(studentId, ['student']);

  // Lesson scheduled 48h from now inside a 4-hour availability window
  const oldStart = new Date('2026-12-15T03:00:00.000Z');
  const oldEnd = new Date('2026-12-15T04:00:00.000Z');
  const availStart = new Date('2026-12-15T03:00:00.000Z');
  const availEnd = new Date('2026-12-15T07:00:00.000Z');

  const enrollment = makeEnrollment({
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
  });
  const oldLesson: Lesson = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    availability_id: availabilityId,
    starts_at: oldStart,
    ends_at: oldEnd,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: new Date('2026-12-10T00:00:00.000Z'),
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
  };

  let cancelCalled = false;
  let createCalled = false;
  let rescheduleInserted = false;

  const tx = makeTx(async <T extends object>(sql: string) => {
    if (sql.includes('INSERT INTO lesson_reschedules')) {
      rescheduleInserted = true;
    }
    if (sql.includes('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE')) {
      return { rows: [{ id: enrollmentId }] as unknown as T[], rowCount: 1 };
    }
    if (sql.includes('FROM enrollments e WHERE e.id=$1')) {
      return { rows: [enrollment] as unknown as T[], rowCount: 1 };
    }
    if (sql.includes('SELECT id FROM lessons WHERE id=$1 FOR UPDATE')) {
      return { rows: [{ id: lessonId }] as unknown as T[], rowCount: 1 };
    }
    if (sql.includes('FROM lesson_details WHERE id=$1')) {
      return { rows: [oldLesson] as unknown as T[], rowCount: 1 };
    }
    if (sql.includes('FROM enrollment_requests r WHERE r.enrollment_id=$1')) {
      return { rows: [] as T[], rowCount: 0 };
    }
    return { rows: [] as T[], rowCount: 0 };
  });

  const idem = {
    execute: async <T>(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _body: unknown,
      fn: (t: Transaction) => Promise<{ status: number; body: T }>,
    ) => fn(tx),
  } as unknown as Idempotency;

  const availabilities = {
    lock: async () => ({
      id: availabilityId,
      teacher_id: teacherId,
      starts_at: availStart,
      ends_at: availEnd,
      version: 1,
    }),
  } as unknown as AvailabilityRepository;

  const lessons = {
    reference: async () => ({
      id: lessonId,
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
    }),
    activeUserWithRole: async () => true,
    isBookableTeacher: async () => true,
    teacherBufferMinutes: async () => 0,
    checkTeacherBufferAndDailyCap: async () => undefined,
    teacherDefaultMeetingUrl: async () => null,
    providerEventId: async () => null,
    cancel: async () => {
      cancelCalled = true;
      return { ...oldLesson, status: 'cancelled' as const, version: 2 };
    },
    create: async () => {
      createCalled = true;
      return { ...oldLesson, id: randomUUID() };
    },
    find: async () => ({ ...oldLesson, id: randomUUID(), reschedule_count: 1 }),
  } as unknown as LessonRepository;

  const service = new RescheduleService(idem, clock, availabilities, lessons);

  // Submitting exact same availability_id and start instant (even formatted without .000) must reject with 422 SAME_SLOT
  await assert.rejects(
    () =>
      service.reschedule(
        studentActor,
        lessonId,
        {
          availability_id: availabilityId,
          starts_at: '2026-12-15T03:00:00Z',
          version: 1,
          reason: 'Thử đổi trùng giờ cũ',
        },
        randomUUID(),
      ),
    (err: unknown) => err instanceof AppError && err.status === 422 && err.code === 'SAME_SLOT',
  );

  assert.equal(cancelCalled, false, 'Old lesson must not be cancelled on SAME_SLOT');
  assert.equal(createCalled, false, 'New lesson must not be created on SAME_SLOT');
  assert.equal(
    rescheduleInserted,
    false,
    'reschedule_count chain must not be incremented on SAME_SLOT',
  );
});
