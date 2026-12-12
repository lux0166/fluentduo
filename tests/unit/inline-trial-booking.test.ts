import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { Pagination } from '../../apps/api/src/shared/database/pagination';
import { teacherQuery } from '../../apps/api/src/modules/academics/academics.dto';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import type { AcademicsRepository } from '../../apps/api/src/modules/academics/academics.repository';
import {
  enrollmentSelectionUpdate,
  enrollmentSubmission,
} from '../../apps/api/src/modules/academics/enrollment-requests.dto';
import {
  EnrollmentRequestsService,
  type Stage2ModuleTrigger,
} from '../../apps/api/src/modules/academics/enrollment-requests.service';
import type { AvailabilityRepository } from '../../apps/api/src/modules/scheduling/availability.repository';
import type { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
import { RecurringAvailabilityService } from '../../apps/api/src/modules/scheduling/recurring-availability.service';
import { PceAsyncTriggerService } from '../../apps/api/src/modules/pce/application/pce-async-trigger.service';
import type { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';

class FixedClock extends Clock {
  instant = new Date('2026-12-11T10:00:00.000Z');
  override now(): Date {
    return new Date(this.instant.getTime());
  }
}

function makeStudentActor(id = randomUUID()): Actor {
  return {
    id,
    session_id: randomUUID(),
    display_name: 'Josh Man',
    email: 'josh@example.invalid',
    roles: ['student'],
    permissions: [],
    must_change_password: false,
    csrf_token_hash: 'h',
  };
}

test('enrollmentSubmission accepts initial_slot only for trial and PATCH schema rejects initial_slot', () => {
  const courseId = randomUUID();
  const mentorId = randomUUID();
  const availId = randomUUID();
  const startsAt = '2026-12-12T10:00:00.000Z';

  const okTrial = enrollmentSubmission.safeParse({
    course_id: courseId,
    mentor_id: mentorId,
    request_kind: 'trial',
    initial_slot: { availability_id: availId, starts_at: startsAt },
  });
  assert.equal(okTrial.success, true);

  const badStandard = enrollmentSubmission.safeParse({
    course_id: courseId,
    mentor_id: mentorId,
    request_kind: 'standard',
    initial_slot: { availability_id: availId, starts_at: startsAt },
  });
  assert.equal(badStandard.success, false);

  const badOmittedKind = enrollmentSubmission.safeParse({
    course_id: courseId,
    mentor_id: mentorId,
    initial_slot: { availability_id: availId, starts_at: startsAt },
  });
  assert.equal(badOmittedKind.success, false);

  const badPatch = enrollmentSelectionUpdate.safeParse({
    course_id: courseId,
    mentor_id: mentorId,
    request_kind: 'trial',
    version: 1,
    initial_slot: { availability_id: availId, starts_at: startsAt },
  });
  assert.equal(badPatch.success, false);
});

test('teacherQuery accepts valid duration_minutes and AcademicsService.teachers enriches first_purchase slot metadata', async () => {
  const parsed = teacherQuery.safeParse({ first_purchase: 'true', duration_minutes: '45' });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data.duration_minutes, 45);

  const invalid = teacherQuery.safeParse({ first_purchase: 'true', duration_minutes: '17' });
  assert.equal(invalid.success, false);

  const student = makeStudentActor();
  const teacherWithSlots = randomUUID();
  const teacherWithoutSlots = randomUUID();
  const firstSlotStart = new Date('2026-12-12T09:00:00.000Z');
  const secondSlotStart = new Date('2026-12-12T10:00:00.000Z');
  const slotCalls: Array<{ teacherId: string; duration: number }> = [];

  const fakeRepo = {
    teachers: async () => ({
      items: [
        {
          id: teacherWithoutSlots,
          display_name: 'Teacher Zero',
          headline: null,
          bio: 'Bio 0',
          specialties: 'IELTS',
          timezone: 'Asia/Ho_Chi_Minh',
          created_at: '2026-12-01T00:00:00.000000Z',
        },
        {
          id: teacherWithSlots,
          display_name: 'Teacher Open',
          headline: 'Speaking',
          bio: 'Bio 1',
          specialties: 'Communication',
          timezone: 'Asia/Ho_Chi_Minh',
          created_at: '2026-12-01T00:00:00.000000Z',
        },
      ],
      next_cursor: null,
    }),
  } as unknown as AcademicsRepository;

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
      durationMinutes: number,
    ) => {
      slotCalls.push({ teacherId, duration: durationMinutes });
      if (teacherId === teacherWithSlots) {
        return [
          {
            availability_id: randomUUID(),
            teacher_id: teacherWithSlots,
            starts_at: firstSlotStart,
            ends_at: new Date(firstSlotStart.getTime() + durationMinutes * 60_000),
          },
          {
            availability_id: randomUUID(),
            teacher_id: teacherWithSlots,
            starts_at: secondSlotStart,
            ends_at: new Date(secondSlotStart.getTime() + durationMinutes * 60_000),
          },
        ];
      }
      return [];
    },
  } as unknown as AvailabilityRepository;

  const config = new AppConfig({
    APP_ORIGIN: 'https://test.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'u'.repeat(40),
  });
  const service = new AcademicsService(
    {} as Database,
    fakeRepo,
    undefined,
    config,
    new FixedClock(),
    fakeAvailability,
  );

  const page = await service.teachers(student, {
    limit: 20,
    first_purchase: 'true',
    duration_minutes: 45,
  });

  assert.equal(slotCalls.length, 2);
  assert.deepEqual(
    slotCalls.map((c) => c.duration),
    [45, 45],
  );
  const zeroRow = page.items.find((item) => item.id === teacherWithoutSlots);
  const openRow = page.items.find((item) => item.id === teacherWithSlots);
  assert.equal(zeroRow?.upcoming_slots_count, 0);
  assert.equal(zeroRow?.next_slot_at, null);
  assert.equal(openRow?.upcoming_slots_count, 2);
  assert.equal(openRow?.next_slot_at, firstSlotStart.toISOString());
});

test('EnrollmentRequestsService.submit with initial_slot books atomically and sequences Stage 2 -> Stage 3', async () => {
  const student = makeStudentActor();
  const courseId = randomUUID();
  const mentorId = randomUUID();
  const enrollmentId = randomUUID();
  const availabilityId = randomUUID();
  const bookedLessonId = randomUUID();
  const startsAt = '2026-12-12T10:00:00.000Z';

  let lastInsertedRequestId = '';
  const tx = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM student_profiles p JOIN users u')) {
        return { rows: [{ user_id: student.id }], rowCount: 1 };
      }
      if (sql.includes('FROM enrollment_requests') && sql.includes("status IN ('pending'")) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('FROM enrollments WHERE student_id=')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('AS used')) {
        return { rows: [{ used: false }], rowCount: 1 };
      }
      if (
        sql.includes('SELECT id, code, package_units, price_vnd, is_trial_eligible FROM courses')
      ) {
        return {
          rows: [
            {
              id: courseId,
              code: 'TRIAL-1',
              package_units: 1,
              price_vnd: 0,
              is_trial_eligible: true,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT lesson_duration_minutes FROM courses')) {
        return { rows: [{ lesson_duration_minutes: 60 }], rowCount: 1 };
      }
      if (sql.includes('SELECT p.default_meeting_url') && sql.includes('FROM users u')) {
        return {
          rows: [
            {
              default_meeting_url: 'https://meet.google.com/abc-defg-hij',
              is_listed_publicly: true,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO enrollment_requests')) {
        lastInsertedRequestId = String(params?.[0] ?? '');
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('WHERE r.id=$1')) {
        return {
          rows: [
            {
              id: lastInsertedRequestId,
              student_id: student.id,
              course_id: courseId,
              mentor_id: mentorId,
              request_kind: 'trial',
              student_name: student.display_name,
              course_name: 'Học thử 1-1',
              mentor_name: 'Thầy Khôi',
              status: 'approved',
              enrollment_id: enrollmentId,
              reason: null,
              version: 2,
              created_at: '2026-12-11T10:00:00.000000Z',
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Transaction;

  const idem = {
    execute: async <T>(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _payload: unknown,
      fn: (client: Transaction) => Promise<{ status: number; body: T }>,
    ) => fn(tx),
  } as unknown as Idempotency;

  const academics = {
    createEnrollment: async () => ({ id: enrollmentId }),
  } as unknown as AcademicsRepository;

  const availability = {
    slots: async () => [
      {
        availability_id: availabilityId,
        teacher_id: mentorId,
        starts_at: new Date(startsAt),
        ends_at: new Date('2026-12-12T11:00:00.000Z'),
      },
    ],
  } as unknown as AvailabilityRepository;

  const bookingCalls: unknown[] = [];
  const provisionedContexts: unknown[] = [];
  const fakeBooking = {
    bookLessonInTx: async (_tx: SqlClient, _actor: Actor, input: unknown) => {
      bookingCalls.push(input);
      return {
        lesson: { id: bookedLessonId },
        credits: { available: 0, reserved: 1, consumed: 0 },
        meetingContext: { lessonId: bookedLessonId, teacherId: mentorId },
      };
    },
    provisionBookedLessonMeeting: async (ctx: unknown) => {
      provisionedContexts.push(ctx);
      return null;
    },
  } as unknown as BookingService;

  const sequencedCalls: Array<{ enrollmentId: string; studentId: string; bookedLessonId: string }> =
    [];
  const fakeStage2: Stage2ModuleTrigger = {
    triggerStage2Module1: async () => {
      throw new Error('Should call triggerStage2ThenStage3 instead');
    },
    triggerStage2ThenStage3: async (enrId, stuId, lessonId) => {
      sequencedCalls.push({ enrollmentId: enrId, studentId: stuId, bookedLessonId: lessonId });
    },
  };

  const config = new AppConfig({
    APP_ORIGIN: 'https://test.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'u'.repeat(40),
  });

  const service = new EnrollmentRequestsService(
    {} as Database,
    config,
    new FixedClock(),
    idem,
    {} as Pagination,
    academics,
    availability,
    fakeStage2,
    undefined,
    fakeBooking,
  );

  const res = await service.submit(
    student,
    {
      course_id: courseId,
      mentor_id: mentorId,
      request_kind: 'trial',
      initial_slot: { availability_id: availabilityId, starts_at: startsAt },
    },
    randomUUID(),
  );

  assert.equal(res.status, 201);
  const body = res.body as { enrollment_id: string | null; booked_lesson_id?: string };
  assert.equal(body.enrollment_id, enrollmentId);
  assert.equal(body.booked_lesson_id, bookedLessonId);
  assert.equal(bookingCalls.length, 1);
  assert.deepEqual(bookingCalls[0], {
    enrollment_id: enrollmentId,
    availability_id: availabilityId,
    starts_at: startsAt,
  });
  assert.equal(provisionedContexts.length, 1);
  assert.deepEqual(sequencedCalls, [{ enrollmentId, studentId: student.id, bookedLessonId }]);

  // Error inside bookLessonInTx must propagate and never fire post-commit hooks
  const failingBooking = {
    bookLessonInTx: async () => {
      throw new AppError(409, 'SLOT_CONFLICT');
    },
    provisionBookedLessonMeeting: async () => {
      throw new Error('Must not run on rollback');
    },
  } as unknown as BookingService;
  const failingService = new EnrollmentRequestsService(
    {} as Database,
    config,
    new FixedClock(),
    idem,
    {} as Pagination,
    academics,
    availability,
    {
      triggerStage2Module1: async () => {
        throw new Error('Must not run on rollback');
      },
      triggerStage2ThenStage3: async () => {
        throw new Error('Must not run on rollback');
      },
    },
    undefined,
    failingBooking,
  );

  await assert.rejects(
    () =>
      failingService.submit(
        student,
        {
          course_id: courseId,
          mentor_id: mentorId,
          request_kind: 'trial',
          initial_slot: { availability_id: availabilityId, starts_at: startsAt },
        },
        randomUUID(),
      ),
    (err: unknown) => err instanceof AppError && err.status === 409 && err.code === 'SLOT_CONFLICT',
  );
});

test('PceAsyncTriggerService.triggerStage2ThenStage3 waits for Stage 2 before running Stage 3 and drains cleanly', async () => {
  const order: string[] = [];
  const enrollmentId = randomUUID();
  const studentId = randomUUID();
  const lessonId = randomUUID();

  const fakeDb = {
    query: async (sql: string) => {
      if (sql.includes('FROM lessons l')) {
        return {
          rows: [{ enrollment_id: enrollmentId, student_id: studentId, status: 'scheduled' }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Database;

  const fakePlanner = {
    triggerStage2Module1: async () => {
      order.push('stage2:start');
      await new Promise((resolve) => setTimeout(resolve, 25));
      order.push('stage2:end');
      return { module_id: randomUUID() };
    },
    generateStage3PreLesson: async () => {
      order.push('stage3:start');
      return { package_id: randomUUID() };
    },
  } as unknown as CurriculumPlannerService;

  const trigger = new PceAsyncTriggerService(fakeDb, fakePlanner);
  await trigger.triggerStage2ThenStage3(enrollmentId, studentId, lessonId);
  await trigger.drain();

  assert.deepEqual(order, ['stage2:start', 'stage2:end', 'stage3:start']);
});

test('RecurringAvailabilityService schedules delayed startup materialization and clears it on destroy', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  let materializedCalls = 0;

  const fakeDb = {
    query: async () => {
      materializedCalls += 1;
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Database;

  const service = new RecurringAvailabilityService(
    fakeDb,
    new FixedClock(),
    {} as AvailabilityRepository,
    false,
    25,
  );
  try {
    service.onModuleInit();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.ok(materializedCalls >= 1, 'Expected startup materialization tick to run');
    service.onModuleDestroy();

    // Verify destroy cancels startup timer before it fires (important for export-contracts.ts)
    materializedCalls = 0;
    const fastClose = new RecurringAvailabilityService(
      fakeDb,
      new FixedClock(),
      {} as AvailabilityRepository,
      false,
      50,
    );
    fastClose.onModuleInit();
    fastClose.onModuleDestroy();
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(materializedCalls, 0);
  } finally {
    service.onModuleDestroy();
    process.env.NODE_ENV = prevNodeEnv;
  }
});
