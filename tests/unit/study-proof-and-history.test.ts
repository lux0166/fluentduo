import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import type { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { RealtimeBusService } from '../../apps/api/src/shared/realtime/realtime-bus.service';
import type { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { ClassroomProvider } from '../../apps/api/src/modules/scheduling/classroom-provider';
import { ClassroomService } from '../../apps/api/src/modules/scheduling/classroom.service';
import { studyActivitiesQuery } from '../../apps/api/src/modules/ai/ai-practice.dto';
import {
  formatStudyActivityRecord,
  resolveStudyActivityWindow,
  type RawStudyActivityRecord,
} from '../../apps/api/src/modules/ai/domain/study-loop-policy';
import { AiPracticeRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import { AiPracticeService } from '../../apps/api/src/modules/ai/application/ai-practice.service';
import { learningHistoryQuery } from '../../apps/api/src/modules/audit/learning-history.contract';
import { learningMetadata } from '../../apps/api/src/modules/audit/learning-history.policy';
import { LearningHistoryRepository } from '../../apps/api/src/modules/audit/infrastructure/learning-history.repository';
import { LearningHistoryService } from '../../apps/api/src/modules/audit/learning-history.service';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const TEACHER_ID = '22222222-2222-4222-8222-222222222222';
const MENTOR_ID = '33333333-3333-4333-8333-333333333333';
const OUTSIDER_STUDENT_ID = '44444444-4444-4444-8444-444444444444';
const UNRELATED_TEACHER_ID = '55555555-5555-4555-8555-555555555555';
const ADMIN_ID = '66666666-6666-4666-8666-666666666666';
const ENROLLMENT_ID = '77777777-7777-4777-8777-777777777777';
const LESSON_ID = '88888888-8888-4888-8888-888888888888';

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
    display_name: roles[0] ?? 'User',
    session_id: '99999999-9999-4999-8999-999999999999',
    csrf_token_hash: 'hash',
    must_change_password: false,
  };
}

test('A1: ClassroomService allows student/teacher/mentor to read attendance-log and scratchpad, blocks outsiders, and forbids scratchpad edits on completed/cancelled lessons', async () => {
  const student = makeActor(STUDENT_ID, ['student']);
  const teacher = makeActor(TEACHER_ID, ['teacher']);
  const mentor = makeActor(MENTOR_ID, ['teacher']);
  const outsiderStudent = makeActor(OUTSIDER_STUDENT_ID, ['student']);
  const unrelatedTeacher = makeActor(UNRELATED_TEACHER_ID, ['teacher']);

  let lessonStatus: 'scheduled' | 'completed' | 'cancelled' | 'no_show' = 'completed';
  const updatedAt = new Date('2026-12-09T10:45:00.000Z');
  const joinedAt = new Date('2026-12-09T10:00:00.000Z');
  const leftAt = new Date('2026-12-09T10:50:00.000Z');

  const tx = {
    async query(sql: string, values: readonly unknown[] = []) {
      if (sql.includes('FROM lesson_details')) {
        return {
          rows: [
            {
              id: LESSON_ID,
              enrollment_id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              teacher_id: TEACHER_ID,
              availability_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              starts_at: joinedAt,
              ends_at: leftAt,
              duration_minutes: 50,
              status: lessonStatus,
              lesson_kind: 'regular',
              meeting_url: null,
              cancellation_policy: null,
              cancellation_reason: null,
              cancelled_at: null,
              ended_at: leftAt,
              version: 2,
              created_at: joinedAt,
              rescheduled_from_id: null,
              reschedule_count: 0,
              series_id: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM enrollments WHERE id=$1 AND mentor_id=$2')) {
        return values[1] === MENTOR_ID
          ? { rows: [{ id: ENROLLMENT_ID }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (sql.includes('FROM lesson_classroom_scratchpads')) {
        return {
          rows: [
            {
              lesson_id: LESSON_ID,
              shared_notes: 'Ôn lại thì hiện tại hoàn thành.',
              vocab_items_json: [{ term: 'follow up', meaning: 'theo dõi tiếp' }],
              version: 2,
              updated_by: TEACHER_ID,
              updated_at: updatedAt,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM lesson_classroom_sessions')) {
        return {
          rows: [
            {
              id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              lesson_id: LESSON_ID,
              provider: 'webrtc_p2p',
              room_name: `fd-lesson-${LESSON_ID}`,
              recording_status: 'none',
              recording_r2_key: null,
              duration_seconds: 3000,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM lesson_participant_events')) {
        return {
          rows: [
            {
              id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              user_id: STUDENT_ID,
              role: 'student',
              event_type: 'joined',
              occurred_at: joinedAt,
            },
            {
              id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
              user_id: STUDENT_ID,
              role: 'student',
              event_type: 'left',
              occurred_at: leftAt,
            },
          ],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const fakeDb = {
    transaction: async <T>(work: (t: typeof tx) => Promise<T>) => work(tx),
  } as unknown as Database;

  const config = new AppConfig({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
    APP_ORIGIN: 'https://localhost:8443',
    CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
  });
  const service = new ClassroomService(
    fakeDb,
    { now: () => updatedAt } as Clock,
    new ClassroomProvider(config),
    {} as R2StorageService,
    undefined as unknown as RealtimeBusService,
  );

  // Owning student, assigned teacher, and enrollment mentor can all read post-lesson records
  for (const allowedActor of [student, teacher, mentor]) {
    const pad = await service.getScratchpad(allowedActor, LESSON_ID);
    assert.equal(pad.shared_notes, 'Ôn lại thì hiện tại hoàn thành.');
    assert.equal(pad.vocab_items.length, 1);

    const log = await service.getAttendanceLog(allowedActor, LESSON_ID);
    assert.equal(log.summary.student.total_present_seconds, 3000);
    assert.equal(log.events.length, 2);
  }

  // Outsiders are strictly rejected with 404 (no data leak)
  for (const deniedActor of [outsiderStudent, unrelatedTeacher]) {
    await assert.rejects(
      () => service.getScratchpad(deniedActor, LESSON_ID),
      (err: unknown) => err instanceof AppError && err.status === 404,
    );
    await assert.rejects(
      () => service.getAttendanceLog(deniedActor, LESSON_ID),
      (err: unknown) => err instanceof AppError && err.status === 404,
    );
  }

  // Completed, cancelled, and no_show lessons MUST reject putScratchpad with 409 INVALID_STATE
  for (const closedStatus of ['completed', 'cancelled', 'no_show'] as const) {
    lessonStatus = closedStatus;
    await assert.rejects(
      () =>
        service.putScratchpad(teacher, LESSON_ID, {
          shared_notes: 'Attempt edit after close',
          vocab_items: [],
          version: 2,
        }),
      (err: unknown) =>
        err instanceof AppError && err.status === 409 && err.code === 'INVALID_STATE',
    );
  }

  // Mentor (non-participant) cannot edit scratchpad even when scheduled
  lessonStatus = 'scheduled';
  await assert.rejects(
    () =>
      service.putScratchpad(mentor, LESSON_ID, {
        shared_notes: 'Mentor cannot edit',
        vocab_items: [],
        version: 2,
      }),
    (err: unknown) => err instanceof AppError && err.status === 404,
  );
});

test('A2/A3: studyActivitiesQuery validates date, ranges, bounds, and rejects malformed combinations', () => {
  const validDay = studyActivitiesQuery.parse({
    enrollment_id: ENROLLMENT_ID,
    date: '2026-11-24',
  });
  assert.equal(validDay.date, '2026-11-24');
  assert.equal(validDay.limit, 50);

  const validRange = studyActivitiesQuery.parse({
    enrollment_id: ENROLLMENT_ID,
    from: '2026-10-01T17:00:00.000Z',
    to: '2026-11-01T17:00:00.000Z',
    kind: 'exam',
    include_milestones: 'true',
    limit: '100',
  });
  assert.equal(validRange.kind, 'exam');
  assert.equal(validRange.include_milestones, true);
  assert.equal(validRange.limit, 100);

  // Reject impossible calendar date
  assert.equal(
    studyActivitiesQuery.safeParse({ enrollment_id: ENROLLMENT_ID, date: '2026-02-30' }).success,
    false,
  );
  // Reject combining date + from/to
  assert.equal(
    studyActivitiesQuery.safeParse({
      enrollment_id: ENROLLMENT_ID,
      date: '2026-11-24',
      from: '2026-11-23T17:00:00.000Z',
      to: '2026-11-24T17:00:00.000Z',
    }).success,
    false,
  );
  // Reject partial range
  assert.equal(
    studyActivitiesQuery.safeParse({
      enrollment_id: ENROLLMENT_ID,
      from: '2026-11-23T17:00:00.000Z',
    }).success,
    false,
  );
  // Reject reversed range
  assert.equal(
    studyActivitiesQuery.safeParse({
      enrollment_id: ENROLLMENT_ID,
      from: '2026-11-24T17:00:00.000Z',
      to: '2026-11-23T17:00:00.000Z',
    }).success,
    false,
  );
  // Reject > 90-day range
  assert.equal(
    studyActivitiesQuery.safeParse({
      enrollment_id: ENROLLMENT_ID,
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-06-01T00:00:00.000Z',
    }).success,
    false,
  );
});

test('A2/A3: resolveStudyActivityWindow and formatStudyActivityRecord handle all 10 activity kinds and edge cases without technical jargon', () => {
  const now = new Date('2026-11-24T05:00:00.000Z');
  const dayWin = resolveStudyActivityWindow({ date: '2026-11-24' }, now);
  assert.deepEqual(dayWin, {
    date: '2026-11-24',
    fromIso: '2026-11-23T17:00:00.000Z',
    toExclusiveIso: '2026-11-24T17:00:00.000Z',
  });

  const defaultWin = resolveStudyActivityWindow({}, now);
  assert.equal(defaultWin.date, null);
  assert.equal(defaultWin.fromIso, '2026-10-25T17:00:00.000Z');
  assert.equal(defaultWin.toExclusiveIso, '2026-11-24T17:00:00.000Z');

  const base: Omit<RawStudyActivityRecord, 'id' | 'kind' | 'entity_id'> = {
    occurred_at: '2026-11-24T08:00:00.000Z',
    title: null,
    skill: null,
    score: null,
    score_max: null,
    unit_label: null,
    status: null,
    duration_minutes: null,
    has_notes: null,
    attempt_no: null,
    extra_score: null,
    extra_max: null,
    turn_count: null,
    achieved_cefr: null,
    mastery_decision: null,
    summary_payload: null,
  };

  const samples: RawStudyActivityRecord[] = [
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000001',
      kind: 'lesson',
      entity_id: LESSON_ID,
      title: 'Buổi học 1–1 với Trần Lan',
      duration_minutes: 60,
      has_notes: true,
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000002',
      kind: 'assignment',
      entity_id: LESSON_ID,
      title: 'Writing Task 2',
      skill: 'writing',
      score: 0,
      score_max: 100,
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000003',
      kind: 'ai_practice',
      entity_id: LESSON_ID,
      title: 'Climate Policy Reading',
      skill: 'reading',
      score: 6.5,
      score_max: 9,
      unit_label: 'band',
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000004',
      kind: 'review_log',
      entity_id: LESSON_ID,
      title: 'mitigate environmental impact',
      skill: 'reading',
      status: 'good',
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000005',
      kind: 'exam',
      entity_id: LESSON_ID,
      title: 'IELTS Mini Mock Test',
      score: 80,
      score_max: 100,
      unit_label: '%',
      extra_score: 8,
      extra_max: 10,
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000006',
      kind: 'ai_conversation',
      entity_id: LESSON_ID,
      title: 'Standup meeting',
      skill: 'speaking',
      status: 'completed',
      turn_count: 6,
      summary_payload: { estimated_score: 7.0, unit_label: 'band', cefr_level: 'B2' },
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000007',
      kind: 'pce_evaluation',
      entity_id: LESSON_ID,
      title: 'Chặng 1: Workplace Foundations',
      score: 78,
      score_max: 100,
      achieved_cefr: 'B2',
      mastery_decision: 'advance',
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000008',
      kind: 'assessment',
      entity_id: LESSON_ID,
      title: 'Đánh giá IELTS Học thuật',
      score: 6.5,
      score_max: 9,
      unit_label: 'band',
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000009',
      kind: 'learning_plan',
      entity_id: LESSON_ID,
      title: 'Đạt IELTS 6.5',
      attempt_no: 2,
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000010',
      kind: 'goal_evidence',
      entity_id: LESSON_ID,
      title: 'Nói mạch lạc 2 phút',
      skill: 'speaking',
      status: 'independent',
      score: 85,
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000011',
      kind: 'exam',
      entity_id: LESSON_ID,
      title: 'Bài viết tự luận IELTS',
      status: 'submitted',
    },
  ];

  const formatted = samples.map(formatStudyActivityRecord);
  assert.equal(formatted[0]?.result_label, '60 phút · Có nhận xét');
  assert.equal(formatted[1]?.result_label, 'Đã chấm · 0/100');
  assert.equal(formatted[2]?.result_label, 'Band 6,5/9');
  assert.equal(formatted[3]?.result_label, 'Nhớ tốt');
  assert.equal(formatted[4]?.result_label, '80% (8/10)');
  assert.equal(formatted[5]?.result_label, 'Band 7 · B2 · 6 lượt thoại');
  assert.equal(formatted[6]?.result_label, '78/100 · Đạt B2 · Đạt yêu cầu chặng');
  assert.equal(formatted[7]?.result_label, 'Band 6,5/9');
  assert.equal(formatted[8]?.result_label, 'Lộ trình phiên bản 2');
  assert.equal(formatted[9]?.result_label, 'Đạt độc lập · 85/100');
  assert.equal(formatted[10]?.result_label, 'Đã nộp · Chờ chấm điểm');

  for (const item of formatted) {
    assert.doesNotMatch(item.title, /\b(FSRS|PCE|IANA|PDPD)\b/i);
    assert.doesNotMatch(item.result_label ?? '', /\b(FSRS|PCE|IANA|PDPD)\b/i);
  }
});

test('A2/A3: AiPracticeRepository.listEnrollmentStudyActivities queries all real sources and AiPracticeService.getStudyActivities enforces RBAC', async () => {
  const executedSqls: string[] = [];
  const fakeSql = {
    async query(sql: string) {
      executedSqls.push(sql);
      return { rows: [], rowCount: 0 };
    },
  };
  const repo = new AiPracticeRepository();
  const repoRes = await repo.listEnrollmentStudyActivities(fakeSql as never, {
    enrollmentId: ENROLLMENT_ID,
    studentId: STUDENT_ID,
    fromIso: '2026-11-23T17:00:00.000Z',
    toExclusiveIso: '2026-11-24T17:00:00.000Z',
    includeMilestones: true,
    limit: 50,
  });
  assert.equal(repoRes.total_count, 0);
  assert.equal(executedSqls.length, 2);
  for (const table of [
    'lesson_details',
    'submission_attempts',
    'submission_attempt_reviews',
    'ai_practice_attempts',
    'ai_practice_review_logs',
    'exam_attempts',
    'ai_practice_conversations',
    'pce_module_evaluations',
    'assessments',
    'learning_plans',
    'learning_goal_evidence',
  ]) {
    assert.ok(executedSqls[0]?.includes(table), `Missing table ${table} in study-activities SQL`);
  }

  const student = makeActor(STUDENT_ID, ['student']);
  const mentor = makeActor(MENTOR_ID, ['teacher']);
  const lessonTeacher = makeActor(TEACHER_ID, ['teacher']);
  const admin = makeActor(ADMIN_ID, ['admin'], ['academics.view']);
  const unrelatedTeacher = makeActor(UNRELATED_TEACHER_ID, ['teacher']);
  const outsiderStudent = makeActor(OUTSIDER_STUDENT_ID, ['student']);

  const fakeTx = {
    async query(sql: string, values: unknown[] = []) {
      if (sql.includes('FROM lesson_details')) {
        return { rows: [{ has_lesson: values[1] === TEACHER_ID }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const fakeDb = {
    async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      return fn(fakeTx);
    },
  };
  const fakeRepo = {
    async findEnrollment() {
      return {
        id: ENROLLMENT_ID,
        student_id: STUDENT_ID,
        mentor_id: MENTOR_ID,
        status: 'active',
        onboarding_status: 'ready',
      };
    },
    async listEnrollmentStudyActivities() {
      return {
        rows: [],
        counts_by_kind: {
          lesson: 0,
          assignment: 0,
          ai_practice: 0,
          review_log: 0,
          exam: 0,
          ai_conversation: 0,
          pce_evaluation: 0,
          assessment: 0,
          learning_plan: 0,
          goal_evidence: 0,
        },
        total_count: 0,
      };
    },
  };

  const service = new AiPracticeService(
    fakeDb as never,
    { env: {} } as never,
    { now: () => new Date('2026-11-24T05:00:00.000Z') } as never,
    {} as never,
    {} as never,
    fakeRepo as never,
    {} as never,
    {} as never,
  );

  for (const allowed of [student, mentor, lessonTeacher, admin]) {
    const out = await service.getStudyActivities(allowed, {
      enrollment_id: ENROLLMENT_ID,
      date: '2026-11-24',
      limit: 50,
    });
    assert.equal(out.enrollment_id, ENROLLMENT_ID);
    assert.equal(out.date, '2026-11-24');
  }

  await assert.rejects(
    () =>
      service.getStudyActivities(unrelatedTeacher, {
        enrollment_id: ENROLLMENT_ID,
        date: '2026-11-24',
        limit: 50,
      }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
  await assert.rejects(
    () =>
      service.getStudyActivities(outsiderStudent, {
        enrollment_id: ENROLLMENT_ID,
        date: '2026-11-24',
        limit: 50,
      }),
    (err: unknown) => err instanceof AppError && err.status === 404,
  );
});

test('A3: LearningHistoryRepository includes all 5 self-study sources, learningMetadata sanitizes new fields, and student stays 403 on teacher audit endpoint', async () => {
  for (const kind of [
    'ai_practice',
    'ai_conversation',
    'review_log',
    'exam',
    'pce_evaluation',
  ] as const) {
    assert.equal(learningHistoryQuery.safeParse({ entity_type: kind }).success, true);
  }
  assert.equal(learningHistoryQuery.safeParse({ entity_type: 'payment' }).success, false);

  assert.deepEqual(
    learningMetadata({
      title: 'IELTS Mini Mock Test',
      skill: 'reading',
      score_percent: 80,
      score_value: 8,
      score_max: 10,
      unit_label: 'điểm',
      rating: 'good',
      turn_count: 6,
      achieved_cefr: 'B2',
      mastery_decision: 'advance',
      password: 'secret',
      contact: '0901234567',
    }),
    {
      title: 'IELTS Mini Mock Test',
      skill: 'reading',
      score_percent: 80,
      score_value: 8,
      score_max: 10,
      unit_label: 'điểm',
      rating: 'good',
      turn_count: 6,
      achieved_cefr: 'B2',
      mastery_decision: 'advance',
    },
  );
  assert.deepEqual(
    learningMetadata({
      title: 'x'.repeat(501),
      score_percent: 101,
      rating: 'invalid',
      mastery_decision: 'invalid',
    }),
    {},
  );

  let capturedSql = '';
  const historyRepo = new LearningHistoryRepository();
  await historyRepo.list(
    {
      async query(sql: string) {
        capturedSql = sql;
        return { rows: [], rowCount: 0 };
      },
    } as never,
    {
      enrollment_id: ENROLLMENT_ID,
      actor_id: MENTOR_ID,
      admin: false,
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-30T00:00:00.000Z',
      actions: ['ai_practice.attempt_completed'],
    },
    20,
    null,
  );
  for (const table of [
    'audit_events',
    'ai_practice_attempts',
    'ai_practice_conversations',
    'ai_practice_review_logs',
    'exam_attempts',
    'pce_module_evaluations',
  ]) {
    assert.ok(capturedSql.includes(table), `LearningHistoryRepository SQL missing ${table}`);
  }

  // Student actor remains forbidden on mentor/admin audit-backed learning-history endpoint
  const historySvc = new LearningHistoryService(
    {} as never,
    { now: () => new Date('2026-11-24T00:00:00.000Z') } as never,
    {} as never,
    historyRepo,
  );
  await assert.rejects(
    () => historySvc.list(makeActor(STUDENT_ID, ['student']), ENROLLMENT_ID, { limit: 20 }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
});
