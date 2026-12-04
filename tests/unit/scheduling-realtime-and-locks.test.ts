import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import type { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type {
  RealtimeBusService,
  RealtimeEventName,
} from '../../apps/api/src/shared/realtime/realtime-bus.service';
import type { LessonNotesService } from '../../apps/api/src/modules/learning/learning.public';
import { AvailabilityRepository } from '../../apps/api/src/modules/scheduling/availability.repository';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
import { LessonRepository } from '../../apps/api/src/modules/scheduling/lesson.repository';
import { LessonSeriesService } from '../../apps/api/src/modules/scheduling/lesson-series.service';
import { LessonStateService } from '../../apps/api/src/modules/scheduling/lesson-state.service';
import type { MeetingLinkService } from '../../apps/api/src/modules/scheduling/meeting-link.service';
import { RescheduleService } from '../../apps/api/src/modules/scheduling/reschedule.service';
import { SubstitutesService } from '../../apps/api/src/modules/scheduling/substitutes.service';
import type { Lesson } from '../../apps/api/src/modules/scheduling/scheduling.public';

class FixedClock extends Clock {
  instant = new Date('2026-10-01T00:00:00.000Z');
  override now(): Date {
    return new Date(this.instant);
  }
}

interface PublishedEvent {
  userId: string;
  eventName: RealtimeEventName;
  payload: Record<string, unknown>;
}

function makeRealtimeSpy(timeline: string[]) {
  const events: PublishedEvent[] = [];
  const bus = {
    async publishAfterCommit(
      userId: string,
      eventName: RealtimeEventName,
      payload: Record<string, unknown> = {},
    ) {
      timeline.push(`realtime:${eventName}:${userId}`);
      events.push({ userId, eventName, payload });
    },
  } as unknown as RealtimeBusService;
  return { bus, events };
}

function makeActor(
  id: string,
  roles: Actor['roles'],
  permissions: Actor['permissions'] = [],
): Actor {
  return {
    id,
    email: `${id}@example.invalid`,
    roles,
    permissions,
    display_name: `User ${id.slice(0, 6)}`,
    session_id: randomUUID(),
    csrf_token_hash: 'unit-test',
    must_change_password: false,
  };
}

function makeLesson(overrides: Partial<Lesson> = {}): Lesson {
  return {
    id: '00000000-0000-4000-8000-000000000101',
    enrollment_id: '00000000-0000-4000-8000-000000000201',
    student_id: '00000000-0000-4000-8000-000000000301',
    teacher_id: '00000000-0000-4000-8000-000000000401',
    availability_id: '00000000-0000-4000-8000-000000000501',
    starts_at: new Date('2026-10-10T10:00:00.000Z'),
    ends_at: new Date('2026-10-10T11:00:00.000Z'),
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: 'https://meet.google.com/abc-defg-hij',
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: new Date('2026-10-01T00:00:00.000Z'),
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    ...overrides,
  };
}

function assertBefore(
  timeline: readonly string[],
  earlierIdx: number,
  laterIdx: number,
  label: string,
): void {
  assert.ok(
    earlierIdx >= 0,
    `${label}: expected earlier event in timeline [${timeline.join(' -> ')}]`,
  );
  assert.ok(laterIdx >= 0, `${label}: expected later event in timeline [${timeline.join(' -> ')}]`);
  assert.ok(
    earlierIdx < laterIdx,
    `${label}: expected index ${earlierIdx} < ${laterIdx} in [${timeline.join(' -> ')}]`,
  );
}

test('LessonRepository.lockScheduleParticipants deduplicates (case-insensitive), filters empty ids, sorts, and acquires user:<lower> locks', async () => {
  const repo = new LessonRepository();
  const lockedKeys: string[] = [];
  const tx: SqlClient = {
    async query(sql: string, params?: unknown[]) {
      assert.match(
        sql,
        /pg_advisory_xact_lock\s*\(\s*hashtextextended\s*\(\s*\$1\s*,\s*672911\s*\)\s*\)/i,
      );
      lockedKeys.push(String(params?.[0] ?? ''));
      return { rows: [], rowCount: 0 } as never;
    },
  };

  await repo.lockScheduleParticipants(tx, [
    '00000000-0000-4000-8000-00000000000C',
    '',
    ' 00000000-0000-4000-8000-00000000000A ',
    '00000000-0000-4000-8000-00000000000c',
    '   ',
    '00000000-0000-4000-8000-00000000000B',
  ]);

  assert.deepEqual(lockedKeys, [
    'user:00000000-0000-4000-8000-00000000000a',
    'user:00000000-0000-4000-8000-00000000000b',
    'user:00000000-0000-4000-8000-00000000000c',
  ]);
});

test('AvailabilityRepository.slots excludes self lesson buffer block and checks cross-role teacher/student overlaps', async () => {
  const repo = new AvailabilityRepository();
  let capturedSql = '';
  const sql: SqlClient = {
    async query(text: string) {
      capturedSql = text;
      return { rows: [], rowCount: 0 } as never;
    },
  };

  await repo.slots(
    sql,
    '00000000-0000-4000-8000-000000000301',
    '00000000-0000-4000-8000-000000000401',
    new Date('2026-10-10T08:00:00Z'),
    new Date('2026-10-10T12:00:00Z'),
    new Date('2026-10-01T02:00:00Z'),
    new Date('2026-10-30T00:00:00Z'),
    '00000000-0000-4000-8000-000000000101',
    60,
  );

  assert.match(
    capturedSql,
    /l\.teacher_id\s*=\s*\$1[\s\S]*l\.id\s+IS\s+DISTINCT\s+FROM\s+\$7::uuid/i,
  );
  assert.match(
    capturedSql,
    /l\.student_id\s*=\s*\$1[\s\S]*l\.id\s+IS\s+DISTINCT\s+FROM\s+\$7::uuid/i,
  );
  assert.match(capturedSql, /l\.teacher_id\s*=\s*\$6/i);
});

test('BookingService.book locks participants before buffer/cap check and publishes notification.created after commit', async () => {
  const timeline: string[] = [];
  const clock = new FixedClock();
  const studentId = '00000000-0000-4000-8000-000000000301';
  const teacherId = '00000000-0000-4000-8000-000000000401';
  const enrollmentId = '00000000-0000-4000-8000-000000000201';
  const availabilityId = '00000000-0000-4000-8000-000000000501';
  const lessonId = '00000000-0000-4000-8000-000000000101';
  const studentActor = makeActor(studentId, ['student']);
  const lesson = makeLesson({ id: lessonId, student_id: studentId, teacher_id: teacherId });

  const txQueries: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const tx: Transaction = {
    async query(sql: string, params?: unknown[]) {
      txQueries.push({ sql, params });
      if (sql.includes('FROM enrollments WHERE id=$1')) {
        return { rows: [{ id: enrollmentId }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM enrollments e')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: randomUUID(),
              status: 'active',
              onboarding_status: 'ready',
              version: 1,
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM first_purchase_order_mentors')) {
        return { rows: [], rowCount: 0 } as never;
      }
      if (sql.includes('INSERT INTO credit_movements')) {
        return { rows: [], rowCount: 1 } as never;
      }
      if (sql.includes('FROM credit_entries')) {
        return { rows: [{ available: 4, reserved: 1, consumed: 0 }], rowCount: 1 } as never;
      }
      if (
        sql.includes('FROM teacher_profiles WHERE user_id = $1') ||
        sql.includes('FROM student_profiles WHERE user_id = $1')
      ) {
        return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM users WHERE id=$1')) {
        return { rows: [{ email: 'teacher@example.invalid' }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM notification_preferences')) {
        return { rows: [], rowCount: 0 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    },
  } as unknown as Transaction;

  const idem = {
    async execute(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _body: unknown,
      work: (t: Transaction) => Promise<unknown>,
    ) {
      const res = await work(tx);
      timeline.push('tx:commit');
      return res;
    },
  } as unknown as Idempotency;

  const availabilities = {
    async lock() {
      return {
        id: availabilityId,
        teacher_id: teacherId,
        starts_at: new Date('2026-10-10T09:00:00.000Z'),
        ends_at: new Date('2026-10-10T13:00:00.000Z'),
        version: 1,
      };
    },
  } as unknown as AvailabilityRepository;

  const lessons = {
    async activeUserWithRole() {
      return true;
    },
    async courseDurationForEnrollment() {
      return 60;
    },
    async lockScheduleParticipants(_tx: SqlClient, userIds: readonly string[]) {
      timeline.push(`lock:${[...userIds].sort().join(',')}`);
    },
    async checkTeacherBufferAndDailyCap() {
      timeline.push('buffer_cap_check');
    },
    async teacherDefaultMeetingUrl() {
      return 'https://meet.google.com/abc-defg-hij';
    },
    async create() {
      return lesson;
    },
  } as unknown as LessonRepository;

  const db = {} as unknown as Database;
  const { bus, events } = makeRealtimeSpy(timeline);

  const service = new BookingService(
    idem,
    clock,
    availabilities,
    lessons,
    db,
    undefined,
    undefined,
    undefined,
    bus,
  );

  await service.book(
    studentActor,
    {
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-10T10:00:00.000Z',
    },
    randomUUID(),
  );

  const lockIdx = timeline.findIndex((entry) => entry.startsWith('lock:'));
  const checkIdx = timeline.indexOf('buffer_cap_check');
  const commitIdx = timeline.indexOf('tx:commit');
  const rtIdx = timeline.findIndex((entry) => entry.startsWith('realtime:'));

  assert.ok(lockIdx >= 0, 'lockScheduleParticipants must be called');
  assert.ok(
    lockIdx < checkIdx,
    'lockScheduleParticipants must run before checkTeacherBufferAndDailyCap',
  );
  assert.ok(commitIdx < rtIdx, 'SSE event must be published after commit');
  assert.deepEqual(events, [
    {
      userId: teacherId,
      eventName: 'notification.created',
      payload: {
        lesson_id: lessonId,
        kind: 'lesson.booked',
        starts_at: lesson.starts_at,
      },
    },
  ]);
  void txQueries;
});

test('RescheduleService.reschedule locks all 3 participants before buffer/cap check and publishes events for old/new teachers and student after commit', async () => {
  const timeline: string[] = [];
  const clock = new FixedClock();
  const adminId = '00000000-0000-4000-8000-000000000901';
  const studentId = '00000000-0000-4000-8000-000000000301';
  const oldTeacherId = '00000000-0000-4000-8000-000000000401';
  const newTeacherId = '00000000-0000-4000-8000-000000000402';
  const enrollmentId = '00000000-0000-4000-8000-000000000201';
  const oldAvailId = '00000000-0000-4000-8000-000000000501';
  const newAvailId = '00000000-0000-4000-8000-000000000502';
  const oldLessonId = '00000000-0000-4000-8000-000000000101';
  const newLessonId = '00000000-0000-4000-8000-000000000102';
  const adminActor = makeActor(adminId, ['admin'], ['scheduling.manage']);

  const oldLesson = makeLesson({
    id: oldLessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: oldTeacherId,
    availability_id: oldAvailId,
    starts_at: new Date('2026-10-10T10:00:00.000Z'),
    ends_at: new Date('2026-10-10T11:00:00.000Z'),
  });
  const newLesson = makeLesson({
    id: newLessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: newTeacherId,
    availability_id: newAvailId,
    starts_at: new Date('2026-10-11T10:00:00.000Z'),
    ends_at: new Date('2026-10-11T11:00:00.000Z'),
    rescheduled_from_id: oldLessonId,
    reschedule_count: 1,
  });

  const tx: Transaction = {
    async query(sql: string) {
      if (sql.includes('FROM enrollments WHERE id=$1 FOR UPDATE')) {
        return { rows: [{ id: enrollmentId }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM enrollments e')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: oldTeacherId,
              course_id: randomUUID(),
              status: 'active',
              onboarding_status: 'ready',
              version: 1,
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM lesson_details WHERE id=$1')) {
        return { rows: [oldLesson], rowCount: 1 } as never;
      }
      if (sql.includes('FROM credit_entries')) {
        return { rows: [{ available: 4, reserved: 1, consumed: 0 }], rowCount: 1 } as never;
      }
      if (
        sql.includes('FROM teacher_profiles WHERE user_id = $1') ||
        sql.includes('FROM student_profiles WHERE user_id = $1')
      ) {
        return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM users WHERE id=$1')) {
        return { rows: [{ email: 'user@example.invalid' }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    },
  } as unknown as Transaction;

  const idem = {
    async execute(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _body: unknown,
      work: (t: Transaction) => Promise<unknown>,
    ) {
      const res = await work(tx);
      timeline.push('tx:commit');
      return res;
    },
  } as unknown as Idempotency;

  const availabilities = {
    async lock(_tx: SqlClient, availId: string) {
      return {
        id: availId,
        teacher_id: availId === oldAvailId ? oldTeacherId : newTeacherId,
        starts_at: new Date('2026-10-10T08:00:00.000Z'),
        ends_at: new Date('2026-10-12T18:00:00.000Z'),
        version: 1,
      };
    },
  } as unknown as AvailabilityRepository;

  const lessons = {
    async reference() {
      return { enrollment_id: enrollmentId, availability_id: oldAvailId };
    },
    async activeUserWithRole() {
      return true;
    },
    async lockScheduleParticipants(_tx: SqlClient, userIds: readonly string[]) {
      timeline.push(`lock:${[...userIds].sort().join(',')}`);
    },
    async checkTeacherBufferAndDailyCap() {
      timeline.push('buffer_cap_check');
    },
    async teacherDefaultMeetingUrl() {
      return 'https://meet.google.com/abc-defg-hij';
    },
    async providerEventId() {
      return null;
    },
    async cancel() {
      return { ...oldLesson, status: 'cancelled', version: 2 };
    },
    async create() {
      return newLesson;
    },
    async find() {
      return newLesson;
    },
  } as unknown as LessonRepository;

  const { bus, events } = makeRealtimeSpy(timeline);
  const service = new RescheduleService(
    idem,
    clock,
    availabilities,
    lessons,
    undefined,
    undefined,
    undefined,
    undefined,
    bus,
  );

  await service.reschedule(
    adminActor,
    oldLessonId,
    {
      availability_id: newAvailId,
      starts_at: '2026-10-11T10:00:00.000Z',
      reason: 'Need another time',
      version: 1,
    },
    randomUUID(),
  );

  const lockEntry = timeline.find((entry) => entry.startsWith('lock:'));
  assert.equal(lockEntry, `lock:${[studentId, oldTeacherId, newTeacherId].sort().join(',')}`);
  assertBefore(
    timeline,
    timeline.indexOf(lockEntry ?? ''),
    timeline.indexOf('buffer_cap_check'),
    'reschedule lock before buffer/cap',
  );
  assertBefore(
    timeline,
    timeline.indexOf('tx:commit'),
    timeline.findIndex((e) => e.startsWith('realtime:')),
    'reschedule commit before realtime',
  );
  assert.deepEqual(events, [
    {
      userId: oldTeacherId,
      eventName: 'notification.created',
      payload: { lesson_id: oldLessonId, kind: 'lesson.cancelled', starts_at: oldLesson.starts_at },
    },
    {
      userId: newTeacherId,
      eventName: 'notification.created',
      payload: {
        lesson_id: newLessonId,
        kind: 'lesson.rescheduled',
        starts_at: newLesson.starts_at,
      },
    },
    {
      userId: studentId,
      eventName: 'notification.created',
      payload: {
        lesson_id: newLessonId,
        kind: 'lesson.rescheduled',
        starts_at: newLesson.starts_at,
      },
    },
  ]);
});

test('LessonSeriesService.preview checks buffer_minutes, max_lessons_per_day, external busy blocks, and cross-role overlaps', async () => {
  const clock = new FixedClock();
  const studentId = '00000000-0000-4000-8000-000000000301';
  const teacherId = '00000000-0000-4000-8000-000000000401';
  const enrollmentId = '00000000-0000-4000-8000-000000000201';
  const studentActor = makeActor(studentId, ['student']);

  // Anchor: 2026-10-05T10:00:00Z (Monday) across 4 weeks:
  // Week 1 (2026-10-05 10:00-11:00Z): teacher has adjacent lesson 09:00-10:00Z -> buffer 15m triggers SLOT_CONFLICT
  // Week 2 (2026-10-12 10:00-11:00Z): teacher already has 2 lessons earlier on 2026-10-12 (max_lessons_per_day=2) -> DAILY_LESSON_LIMIT_REACHED
  // Week 3 (2026-10-19 10:00-11:00Z): teacher has external busy block 10:30-11:30Z -> SLOT_CONFLICT
  // Week 4 (2026-10-26 10:00-11:00Z): teacher is student in another lesson 09:00-10:00Z (adjacent, no buffer!) -> available;
  //   wait let's also check student-as-teacher cross-role overlap in a separate assertion or week!
  const availRows = [
    {
      id: 'avail-1',
      starts_at: new Date('2026-10-05T08:00:00Z'),
      ends_at: new Date('2026-10-05T14:00:00Z'),
    },
    {
      id: 'avail-2',
      starts_at: new Date('2026-10-12T08:00:00Z'),
      ends_at: new Date('2026-10-12T14:00:00Z'),
    },
    {
      id: 'avail-3',
      starts_at: new Date('2026-10-19T08:00:00Z'),
      ends_at: new Date('2026-10-19T14:00:00Z'),
    },
    {
      id: 'avail-4',
      starts_at: new Date('2026-10-26T08:00:00Z'),
      ends_at: new Date('2026-10-26T14:00:00Z'),
    },
  ];

  const busyRows = [
    // Week 1: teacher's own lesson ends right at 10:00Z -> blocked by 15m buffer
    {
      teacher_id: teacherId,
      student_id: 'other-stu-1',
      starts_at: new Date('2026-10-05T09:00:00Z'),
      ends_at: new Date('2026-10-05T10:00:00Z'),
    },
    // Week 2: 2 lessons earlier on 2026-10-12 in UTC -> hits max_lessons_per_day=2
    {
      teacher_id: teacherId,
      student_id: 'other-stu-2',
      starts_at: new Date('2026-10-12T01:00:00Z'),
      ends_at: new Date('2026-10-12T02:00:00Z'),
    },
    {
      teacher_id: teacherId,
      student_id: 'other-stu-3',
      starts_at: new Date('2026-10-12T03:00:00Z'),
      ends_at: new Date('2026-10-12T04:00:00Z'),
    },
    // Week 4: teacher is attending as student adjacent 09:00-10:00Z (should NOT trigger teacher buffer!)
    {
      teacher_id: 'other-teacher-1',
      student_id: teacherId,
      starts_at: new Date('2026-10-26T09:00:00Z'),
      ends_at: new Date('2026-10-26T10:00:00Z'),
    },
  ];

  const externalBusyRows = [
    {
      starts_at: new Date('2026-10-19T10:30:00Z'),
      ends_at: new Date('2026-10-19T11:30:00Z'),
    },
  ];

  let busySql = '';
  const tx: Transaction = {
    async query(sql: string) {
      if (sql.includes('SET TRANSACTION ISOLATION LEVEL'))
        return { rows: [], rowCount: 0 } as never;
      if (sql.includes('FROM enrollments WHERE id=$1')) {
        return {
          rows: [{ id: enrollmentId }],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM enrollments e')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: randomUUID(),
              status: 'active',
              onboarding_status: 'ready',
              version: 1,
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM first_purchase_order_mentors'))
        return { rows: [], rowCount: 0 } as never;
      if (sql.includes('FROM teacher_profiles WHERE user_id=$1')) {
        return {
          rows: [
            {
              user_id: teacherId,
              timezone: 'UTC',
              buffer_minutes: 15,
              max_lessons_per_day: 2,
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM credit_entries')) {
        return { rows: [{ available: 10, reserved: 0, consumed: 0 }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM teacher_availabilities')) {
        return { rows: availRows, rowCount: availRows.length } as never;
      }
      if (sql.includes('FROM lesson_details')) {
        busySql = sql;
        return { rows: busyRows, rowCount: busyRows.length } as never;
      }
      if (sql.includes('FROM teacher_external_busy_blocks')) {
        return { rows: externalBusyRows, rowCount: externalBusyRows.length } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    },
  } as unknown as Transaction;

  const db = {
    async transaction<T>(fn: (t: Transaction) => Promise<T>): Promise<T> {
      return fn(tx);
    },
  } as unknown as Database;

  const service = new LessonSeriesService(
    db,
    {} as Idempotency,
    clock,
    new AvailabilityRepository(),
    {
      async courseDurationForEnrollment() {
        return 60;
      },
      async activeUserWithRole() {
        return true;
      },
      async teacherDefaultMeetingUrl() {
        return 'https://meet.google.com/abc-defg-hij';
      },
    } as unknown as LessonRepository,
  );

  const preview = await service.preview(studentActor, {
    enrollment_id: enrollmentId,
    teacher_id: teacherId,
    anchor_starts_at: '2026-10-05T10:00:00.000Z',
    weeks: 4,
  });

  assert.match(
    busySql,
    /teacher_id\s*=\s*\$1\s+OR\s+student_id\s*=\s*\$1\s+OR\s+student_id\s*=\s*\$2\s+OR\s+teacher_id\s*=\s*\$2/i,
  );
  assert.deepEqual(
    preview.slots.map((s) => ({ status: s.status, reason: s.conflict_reason })),
    [
      { status: 'conflict', reason: 'SLOT_CONFLICT' },
      { status: 'conflict', reason: 'DAILY_LESSON_LIMIT_REACHED' },
      { status: 'conflict', reason: 'SLOT_CONFLICT' },
      { status: 'available', reason: null },
    ],
  );

  // Now verify cross-role exact overlap: student is teaching a lesson 10:30-11:30Z on Week 4 -> SLOT_CONFLICT
  busyRows.push({
    teacher_id: studentId,
    student_id: 'other-stu-4',
    starts_at: new Date('2026-10-26T10:30:00Z'),
    ends_at: new Date('2026-10-26T11:30:00Z'),
  });
  const previewCrossRole = await service.preview(studentActor, {
    enrollment_id: enrollmentId,
    teacher_id: teacherId,
    anchor_starts_at: '2026-10-05T10:00:00.000Z',
    weeks: 4,
  });
  assert.equal(previewCrossRole.slots[3]?.status, 'conflict');
  assert.equal(previewCrossRole.slots[3]?.conflict_reason, 'SLOT_CONFLICT');
});

test('LessonSeriesService.book locks participants before loop, records in-app notifications without email_outbox duplicate, and emits notification.created after commit', async () => {
  const timeline: string[] = [];
  const clock = new FixedClock();
  const studentId = '00000000-0000-4000-8000-000000000301';
  const teacherId = '00000000-0000-4000-8000-000000000401';
  const enrollmentId = '00000000-0000-4000-8000-000000000201';
  const avail1 = '00000000-0000-4000-8000-000000000501';
  const avail2 = '00000000-0000-4000-8000-000000000502';
  const studentActor = makeActor(studentId, ['student']);
  const createdLessonIds = [
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000102',
  ];
  let createIdx = 0;
  let emailOutboxInsertCount = 0;
  const insertedNotificationKeys: string[] = [];

  const tx: Transaction = {
    async query(sql: string, params?: unknown[]) {
      if (sql.includes('FROM enrollments WHERE id=$1')) {
        return {
          rows: [{ id: enrollmentId }],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM enrollments e')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: randomUUID(),
              status: 'active',
              onboarding_status: 'ready',
              version: 1,
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM first_purchase_order_mentors'))
        return { rows: [], rowCount: 0 } as never;
      if (sql.includes('FROM credit_entries')) {
        return { rows: [{ available: 10, reserved: 0, consumed: 0 }], rowCount: 1 } as never;
      }
      if (sql.includes('INSERT INTO booking_series')) {
        return {
          rows: [
            {
              id: params?.[0],
              enrollment_id: enrollmentId,
              teacher_id: teacherId,
              weekday: 1,
              local_time: '10:00',
              weeks_requested: 2,
              created_at: clock.now(),
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (
        sql.includes('FROM teacher_profiles WHERE user_id = $1') ||
        sql.includes('FROM student_profiles WHERE user_id = $1')
      ) {
        return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM users WHERE id=$1')) {
        return { rows: [{ email: 'teacher@example.invalid' }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM notification_preferences')) {
        return { rows: [], rowCount: 0 } as never;
      }
      if (sql.includes('INSERT INTO notifications') && params?.[3]) {
        insertedNotificationKeys.push(String(params[3]));
        return { rows: [], rowCount: 1 } as never;
      }
      if (sql.includes('INSERT INTO email_outbox')) {
        emailOutboxInsertCount += 1;
        return { rows: [], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    },
  } as unknown as Transaction;

  const idem = {
    async execute(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _body: unknown,
      work: (t: Transaction) => Promise<unknown>,
    ) {
      const res = await work(tx);
      timeline.push('tx:commit');
      return res;
    },
  } as unknown as Idempotency;

  const availabilities = {
    async lock(_tx: SqlClient, availId: string) {
      return {
        id: availId,
        teacher_id: teacherId,
        starts_at:
          availId === avail1 ? new Date('2026-10-05T09:00:00Z') : new Date('2026-10-12T09:00:00Z'),
        ends_at:
          availId === avail1 ? new Date('2026-10-05T12:00:00Z') : new Date('2026-10-12T12:00:00Z'),
        version: 1,
      };
    },
    async teacherTimezone() {
      return 'UTC';
    },
  } as unknown as AvailabilityRepository;

  const createdLessons = new Map<string, Lesson>();
  const lessons = {
    async courseDurationForEnrollment() {
      return 60;
    },
    async teacherDefaultMeetingUrl() {
      return 'https://meet.google.com/abc-defg-hij';
    },
    async activeUserWithRole() {
      return true;
    },
    async lockScheduleParticipants(_tx: SqlClient, userIds: readonly string[]) {
      timeline.push(`lock:${[...userIds].sort().join(',')}`);
    },
    async checkTeacherBufferAndDailyCap() {
      timeline.push('buffer_cap_check');
    },
    async create(_tx: SqlClient, _e: string, availId: string, start: Date) {
      const id = createdLessonIds[createIdx++] ?? randomUUID();
      const l = makeLesson({
        id,
        student_id: studentId,
        teacher_id: teacherId,
        availability_id: availId,
        starts_at: start,
        ends_at: new Date(start.getTime() + 60 * 60 * 1000),
      });
      createdLessons.set(id, l);
      return l;
    },
    async find(_tx: SqlClient, id: string) {
      return createdLessons.get(id) ?? makeLesson({ id });
    },
  } as unknown as LessonRepository;

  const { bus, events } = makeRealtimeSpy(timeline);
  const service = new LessonSeriesService(
    {} as Database,
    idem,
    clock,
    availabilities,
    lessons,
    undefined,
    undefined,
    undefined,
    bus,
  );

  const res = await service.book(
    studentActor,
    {
      enrollment_id: enrollmentId,
      teacher_id: teacherId,
      anchor_starts_at: '2026-10-05T10:00:00.000Z',
      weeks_requested: 2,
      items: [
        { week_index: 1, availability_id: avail1, starts_at: '2026-10-05T10:00:00.000Z' },
        { week_index: 2, availability_id: avail2, starts_at: '2026-10-12T10:00:00.000Z' },
      ],
    },
    randomUUID(),
  );

  const seriesId = (res.body as { id: string }).id;
  assertBefore(
    timeline,
    timeline.indexOf(`lock:${[studentId, teacherId].sort().join(',')}`),
    timeline.indexOf('buffer_cap_check'),
    'series lock before buffer/cap',
  );
  assert.ok(insertedNotificationKeys.includes(`series:${seriesId}:booked:${teacherId}`));
  assert.equal(
    emailOutboxInsertCount,
    0,
    'series book must use dispatchLessonScheduledEmails alone instead of duplicating via email_outbox',
  );
  assertBefore(
    timeline,
    timeline.indexOf('tx:commit'),
    timeline.findIndex((e) => e.startsWith('realtime:')),
    'series commit before realtime',
  );
  assert.deepEqual(events, [
    {
      userId: teacherId,
      eventName: 'notification.created',
      payload: {
        lesson_id: createdLessonIds[0],
        series_id: seriesId,
        kind: 'lesson_series.booked',
      },
    },
  ]);
});

test('LessonStateService.cancel emits notification.created after commit to non-actor recipients', async () => {
  const timeline: string[] = [];
  const clock = new FixedClock();
  const studentId = '00000000-0000-4000-8000-000000000301';
  const teacherId = '00000000-0000-4000-8000-000000000401';
  const studentActor = makeActor(studentId, ['student']);
  const lesson = makeLesson({ student_id: studentId, teacher_id: teacherId });

  const tx: Transaction = {
    async query(sql: string) {
      if (sql.includes('FROM lesson_details WHERE id=$1')) {
        return { rows: [lesson], rowCount: 1 } as never;
      }
      if (sql.includes('FROM credit_entries')) {
        return { rows: [{ available: 5, reserved: 0, consumed: 0 }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM users WHERE id=$1')) {
        return { rows: [{ email: 'teacher@example.invalid' }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    },
  } as unknown as Transaction;

  const idem = {
    async execute(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _body: unknown,
      work: (t: Transaction) => Promise<unknown>,
    ) {
      const res = await work(tx);
      timeline.push('tx:commit');
      return res;
    },
  } as unknown as Idempotency;

  const { bus, events } = makeRealtimeSpy(timeline);
  const service = new LessonStateService(
    {} as Database,
    idem,
    clock,
    { env: { MEETING_HOSTS: 'meet.google.com' } } as never,
    {
      async lock() {
        return {};
      },
    } as unknown as AvailabilityRepository,
    {
      async reference() {
        return { enrollment_id: lesson.enrollment_id, availability_id: lesson.availability_id };
      },
      async providerEventId() {
        return null;
      },
      async lessonParticipants() {
        return {
          teacherName: 'Teacher',
          teacherEmail: 'teacher@example.invalid',
          studentName: 'Student',
          studentEmail: 'student@example.invalid',
          courseTitle: 'Course',
        };
      },
      async cancel() {
        return { ...lesson, status: 'cancelled', version: 2 };
      },
    } as unknown as LessonRepository,
    {} as LessonNotesService,
    undefined,
    undefined,
    bus,
  );

  await service.cancel(
    studentActor,
    lesson.id,
    { version: 1, reason: 'Plans changed', accept_late_charge: false },
    randomUUID(),
  );

  assertBefore(
    timeline,
    timeline.indexOf('tx:commit'),
    timeline.findIndex((e) => e.startsWith('realtime:')),
    'cancel commit before realtime',
  );
  assert.deepEqual(events, [
    {
      userId: teacherId,
      eventName: 'notification.created',
      payload: {
        lesson_id: lesson.id,
        kind: 'lesson.cancelled',
        starts_at: lesson.starts_at,
      },
    },
  ]);
});

test('SubstitutesService checks cross-role conflicts, buffer/cap on claim & approve, locks participants on approve, and emits SSE events after commit', async () => {
  const timeline: string[] = [];
  const clock = new FixedClock();
  const reqTeacherId = '00000000-0000-4000-8000-000000000401';
  const candidateId = '00000000-0000-4000-8000-000000000402';
  const studentId = '00000000-0000-4000-8000-000000000301';
  const adminId = '00000000-0000-4000-8000-000000000901';
  const lessonId = '00000000-0000-4000-8000-000000000101';
  const requestId = '00000000-0000-4000-8000-000000000701';

  const candidateActor = makeActor(candidateId, ['teacher']);
  const adminActor = makeActor(adminId, ['admin'], ['scheduling.manage']);
  const lesson = makeLesson({ id: lessonId, student_id: studentId, teacher_id: reqTeacherId });

  let conflictSql = '';
  let reqStatus: 'open' | 'accepted_by_teacher' = 'open';

  const tx: Transaction = {
    async query(sql: string) {
      if (sql.includes('FROM lesson_substitute_requests') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: requestId,
              lesson_id: lessonId,
              requested_by_teacher_id: reqTeacherId,
              candidate_teacher_id: reqStatus === 'accepted_by_teacher' ? candidateId : null,
              reason: 'Sick leave',
              status: reqStatus,
              review_note: null,
              approved_by: null,
              reviewed_at: null,
              version: 1,
              created_at: clock.now(),
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('SELECT id, student_id, starts_at, ends_at, status FROM lesson_details')) {
        return { rows: [lesson], rowCount: 1 } as never;
      }
      if (sql.includes('FROM lesson_details') && sql.includes('tstzrange')) {
        conflictSql = sql;
        return { rows: [], rowCount: 0 } as never;
      }
      if (sql.includes('FROM lesson_details WHERE id=$1')) {
        return { rows: [lesson], rowCount: 1 } as never;
      }
      if (sql.includes('FROM lesson_substitute_requests r')) {
        return {
          rows: [
            {
              id: requestId,
              lesson_id: lessonId,
              requested_by_teacher_id: reqTeacherId,
              requested_by_teacher_name: 'Req Teacher',
              candidate_teacher_id: candidateId,
              candidate_teacher_name: 'Cand Teacher',
              reason: 'Sick leave',
              status: 'accepted_by_teacher',
              review_note: null,
              approved_by: null,
              reviewed_at: null,
              version: 2,
              created_at: clock.now().toISOString(),
              lesson_starts_at: lesson.starts_at.toISOString(),
              lesson_ends_at: lesson.ends_at.toISOString(),
              duration_minutes: 60,
              lesson_status: 'scheduled',
              student_id: studentId,
              student_display_name: 'Student',
              course_title_snapshot: 'Course',
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (
        sql.includes('FROM teacher_profiles WHERE user_id = $1') ||
        sql.includes('FROM student_profiles WHERE user_id = $1')
      ) {
        return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM users WHERE id=$1')) {
        return { rows: [{ email: 'user@example.invalid' }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    },
  } as unknown as Transaction;

  const idem = {
    async execute(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _body: unknown,
      work: (t: Transaction) => Promise<unknown>,
    ) {
      const res = await work(tx);
      timeline.push('tx:commit');
      return res;
    },
  } as unknown as Idempotency;

  const lessons = {
    async activeUserWithRole() {
      return true;
    },
    async reference() {
      return { enrollment_id: lesson.enrollment_id, availability_id: lesson.availability_id };
    },
    async lockScheduleParticipants(_tx: SqlClient, userIds: readonly string[]) {
      timeline.push(`lock:${[...userIds].sort().join(',')}`);
    },
    async checkTeacherBufferAndDailyCap() {
      timeline.push('buffer_cap_check');
    },
    async teacherDefaultMeetingUrl() {
      return 'https://meet.google.com/abc-defg-hij';
    },
    async find() {
      return { ...lesson, teacher_id: candidateId };
    },
  } as unknown as LessonRepository;

  const { bus, events } = makeRealtimeSpy(timeline);
  const availTeacherId = '00000000-0000-4000-8000-000000000409';
  const service = new SubstitutesService(
    {} as Database,
    clock,
    {} as Pagination,
    {
      async lock() {
        return {
          id: lesson.availability_id,
          teacher_id: availTeacherId,
          starts_at: lesson.starts_at,
          ends_at: lesson.ends_at,
          version: 1,
        };
      },
    } as unknown as AvailabilityRepository,
    lessons,
    idem,
    bus,
  );

  // 1) claim
  await service.claim(candidateActor, requestId, { version: 1 }, randomUUID());
  assert.match(conflictSql, /\(teacher_id\s*=\s*\$1\s+OR\s+student_id\s*=\s*\$1\)/i);
  assert.ok(timeline.includes('buffer_cap_check'));
  assert.equal(events.length, 1);
  assert.equal(events[0]?.userId, reqTeacherId);
  assert.equal(events[0]?.eventName, 'notification.created');
  assert.equal(events[0]?.payload.kind, 'substitute.claimed');

  // 2) approve (must lock student, availability.teacher_id, requested_by_teacher_id, and candidateId)
  timeline.length = 0;
  events.length = 0;
  reqStatus = 'accepted_by_teacher';
  await service.approve(adminActor, requestId, { version: 1 }, randomUUID());
  const lockEntry = timeline.find((entry) => entry.startsWith('lock:'));
  assert.equal(
    lockEntry,
    `lock:${[studentId, availTeacherId, reqTeacherId, candidateId].sort().join(',')}`,
  );
  assertBefore(
    timeline,
    timeline.indexOf(lockEntry ?? ''),
    timeline.indexOf('buffer_cap_check'),
    'substitute approve lock before buffer/cap',
  );
  assertBefore(
    timeline,
    timeline.indexOf('tx:commit'),
    timeline.findIndex((e) => e.startsWith('realtime:')),
    'substitute approve commit before realtime',
  );
  assert.deepEqual(
    events.map((e) => ({ userId: e.userId, eventName: e.eventName, kind: e.payload.kind })),
    [
      { userId: studentId, eventName: 'notification.created', kind: 'substitute.approved' },
      { userId: reqTeacherId, eventName: 'notification.created', kind: 'substitute.approved' },
      { userId: candidateId, eventName: 'notification.created', kind: 'substitute.approved' },
    ],
  );

  // 3) reject
  timeline.length = 0;
  events.length = 0;
  reqStatus = 'open';
  await service.reject(
    adminActor,
    requestId,
    { version: 1, review_note: 'No coverage' },
    randomUUID(),
  );
  assertBefore(
    timeline,
    timeline.indexOf('tx:commit'),
    timeline.findIndex((e) => e.startsWith('realtime:')),
    'substitute reject commit before realtime',
  );
  assert.deepEqual(
    events.map((e) => ({ userId: e.userId, eventName: e.eventName, kind: e.payload.kind })),
    [{ userId: reqTeacherId, eventName: 'notification.created', kind: 'substitute.rejected' }],
  );

  // 4) ensure claim propagates buffer/cap AppError
  const failingLessons = {
    ...lessons,
    async checkTeacherBufferAndDailyCap() {
      throw new AppError(409, 'DAILY_LESSON_LIMIT_REACHED');
    },
  } as unknown as LessonRepository;
  const failingService = new SubstitutesService(
    {} as Database,
    clock,
    {} as Pagination,
    {
      async lock() {
        return {};
      },
    } as unknown as AvailabilityRepository,
    failingLessons,
    idem,
    bus,
  );
  reqStatus = 'open';
  await assert.rejects(
    () => failingService.claim(candidateActor, requestId, { version: 1 }, randomUUID()),
    (err: unknown) => err instanceof AppError && err.code === 'DAILY_LESSON_LIMIT_REACHED',
  );
});

test('BookingService.book publishes notification.created AFTER google_calendar attachProvisionedMeeting commits (Codex 4779274472)', async () => {
  const timeline: string[] = [];
  const clock = new FixedClock();
  const studentId = '00000000-0000-4000-8000-000000000301';
  const teacherId = '00000000-0000-4000-8000-000000000401';
  const enrollmentId = '00000000-0000-4000-8000-000000000201';
  const availabilityId = '00000000-0000-4000-8000-000000000501';
  const lessonId = '00000000-0000-4000-8000-000000000101';
  const studentActor = makeActor(studentId, ['student']);
  const lesson = makeLesson({
    id: lessonId,
    student_id: studentId,
    teacher_id: teacherId,
    meeting_url: null,
  });

  const tx: Transaction = {
    async query(sql: string) {
      if (sql.includes('FROM enrollments WHERE id=$1')) {
        return { rows: [{ id: enrollmentId }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM enrollments e')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: randomUUID(),
              status: 'active',
              onboarding_status: 'ready',
              version: 1,
            },
          ],
          rowCount: 1,
        } as never;
      }
      if (sql.includes('FROM credit_entries')) {
        return { rows: [{ available: 4, reserved: 1, consumed: 0 }], rowCount: 1 } as never;
      }
      if (
        sql.includes('FROM teacher_profiles WHERE user_id = $1') ||
        sql.includes('FROM student_profiles WHERE user_id = $1')
      ) {
        return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM users WHERE id=$1')) {
        return { rows: [{ email: 'teacher@example.invalid' }], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    },
  } as unknown as Transaction;

  const idem = {
    async execute(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _body: unknown,
      work: (t: Transaction) => Promise<unknown>,
    ) {
      const res = await work(tx);
      timeline.push('tx:commit');
      return res;
    },
    async updateResponseBody() {
      timeline.push('idem:updated');
    },
  } as unknown as Idempotency;

  const availabilities = {
    async lock() {
      return {
        id: availabilityId,
        teacher_id: teacherId,
        starts_at: new Date('2026-10-10T09:00:00.000Z'),
        ends_at: new Date('2026-10-10T13:00:00.000Z'),
        version: 1,
      };
    },
  } as unknown as AvailabilityRepository;

  const lessons = {
    async activeUserWithRole() {
      return true;
    },
    async courseDurationForEnrollment() {
      return 60;
    },
    async lockScheduleParticipants() {
      timeline.push('lock');
    },
    async checkTeacherBufferAndDailyCap() {
      timeline.push('buffer_cap');
    },
    async teacherDefaultMeetingUrl() {
      return null;
    },
    async create() {
      return lesson;
    },
    async lessonParticipants() {
      return {
        teacherName: 'Teacher',
        teacherEmail: 't@example.invalid',
        studentName: 'Student',
        studentEmail: 's@example.invalid',
        courseTitle: 'Course',
      };
    },
    async attachProvisionedMeeting() {
      timeline.push('meeting:attached');
      return { ...lesson, meeting_url: 'https://meet.google.com/new-url' };
    },
  } as unknown as LessonRepository;

  const meetingLinks = {
    mode: () => 'google_calendar' as const,
    isAutoProvisionEnabled: () => true,
    resolveInTransactionUrl: () => null,
    async provisionForBookedLesson() {
      timeline.push('meeting:provisioned');
      return { meetingUrl: 'https://meet.google.com/new-url', providerEventId: 'evt-1' };
    },
  } as unknown as MeetingLinkService;

  const db = {
    async transaction<T>(fn: (t: Transaction) => Promise<T>): Promise<T> {
      const out = await fn(tx);
      timeline.push('meeting_tx:commit');
      return out;
    },
  } as unknown as Database;

  const { bus } = makeRealtimeSpy(timeline);
  const service = new BookingService(
    idem,
    clock,
    availabilities,
    lessons,
    db,
    meetingLinks,
    undefined,
    undefined,
    bus,
  );

  await service.book(
    studentActor,
    {
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-10T10:00:00.000Z',
    },
    randomUUID(),
  );

  const attachedCommitIdx = timeline.indexOf('meeting_tx:commit');
  const rtIdx = timeline.findIndex((entry) => entry.startsWith('realtime:'));
  assert.ok(attachedCommitIdx >= 0, 'meeting provisioning commit must occur');
  assert.ok(
    rtIdx > attachedCommitIdx,
    `expected SSE publish after meeting commit; got: ${timeline.join(' -> ')}`,
  );
});
