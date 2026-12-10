import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDefaultRubricForQuestion } from '../../apps/api/src/modules/exams/content-validation.policy';
import { validateRubricGradingOutput } from '../../apps/api/src/modules/exams/exam-feedback-loop.policy';
import type { ExamQuestionRecord } from '../../apps/api/src/modules/exams/exams.policy';
import { buildInvoicePdfBuffer } from '../../apps/api/src/modules/billing/invoices.service';
import {
  buildCertificatePdfBuffer,
  extractCertificatePdfActualText,
} from '../../apps/api/src/modules/learning/application/certificates-pdf';
import {
  fitUnicodeFontSize,
  measureUnicodeLineWidth,
  wrapUnicodeLines,
} from '../../apps/api/src/shared/pdf/vietnamese-pdf';
import { AdmissionsService } from '../../apps/api/src/modules/admissions/admissions.service';
import { AuditRepository } from '../../apps/api/src/modules/audit/infrastructure/audit.repository';
import { auditOutput } from '../../apps/api/src/bootstrap/output-schemas';
import { DisputesService } from '../../apps/api/src/modules/scheduling/disputes.service';
import { LessonQueryService } from '../../apps/api/src/modules/scheduling/lesson-query.service';
import type { AvailabilityRepository } from '../../apps/api/src/modules/scheduling/availability.repository';
import type { LessonRepository } from '../../apps/api/src/modules/scheduling/lesson.repository';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import type { UserRepository } from '../../apps/api/src/modules/identity/infrastructure/user.repository';

class FixedClock extends Clock {
  constructor(private currentIso: string) {
    super();
  }
  set(iso: string) {
    this.currentIso = iso;
  }
  override now(): Date {
    return new Date(this.currentIso);
  }
}

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const TEACHER_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const ENROLLMENT_ID = '44444444-4444-4444-8444-444444444444';
const LESSON_ID = '55555555-5555-4555-8555-555555555555';
const AVAIL_ID = '66666666-6666-4666-8666-666666666666';

const studentActor: Actor = {
  id: STUDENT_ID,
  roles: ['student'],
  permissions: [],
  display_name: 'Nguyễn Gia Bảo',
  email: 'student@example.invalid',
  must_change_password: false,
  session_id: '77777777-7777-4777-8777-777777777777',
  csrf_token_hash: '0'.repeat(64),
};

const adminActor: Actor = {
  id: ADMIN_ID,
  roles: ['admin'],
  permissions: ['admissions.view', 'admissions.manage', 'scheduling.manage', 'billing.manage'],
  display_name: 'Quản trị viên',
  email: 'admin@example.invalid',
  must_change_password: false,
  session_id: '88888888-8888-4888-8888-888888888888',
  csrf_token_hash: '0'.repeat(64),
};

test('FULL-ISS-03: LessonQueryService.detail enables can_open_dispute for stale scheduled lessons past ends_at within 7 days and keeps it false before ends_at', async () => {
  const makeLessonRow = (startsAt: string, endsAt: string) => ({
    id: LESSON_ID,
    enrollment_id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    teacher_id: TEACHER_ID,
    availability_id: AVAIL_ID,
    starts_at: startsAt,
    ends_at: endsAt,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: '2026-12-01T00:00:00.000Z',
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
  });

  const runDetail = async (nowIso: string, startsAt: string, endsAt: string) => {
    const lessonRow = makeLessonRow(startsAt, endsAt);
    const tx: SqlClient = {
      query: async (sql: string) => {
        if (sql.includes('FROM lesson_details')) return { rows: [lessonRow], rowCount: 1 };
        if (sql.includes('lesson_notes')) {
          return { rows: [{ has_notes: false, has_feedback: false }], rowCount: 1 };
        }
        if (sql.includes('FROM enrollments WHERE id=')) {
          return {
            rows: [{ status: 'active', mentor_id: TEACHER_ID, course_title_snapshot: 'IELTS 1-1' }],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM users WHERE id=')) {
          return { rows: [{ display_name: 'Cô Mai' }], rowCount: 1 };
        }
        if (sql.includes('FROM lesson_disputes')) return { rows: [], rowCount: 0 };
        if (sql.includes('FROM enrollment_requests')) return { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 0 };
      },
    } as unknown as SqlClient;
    const db = {
      transaction: async <T>(fn: (client: SqlClient) => Promise<T>) => fn(tx),
    } as unknown as Database;
    const lessons = {
      activeUserWithRole: async () => true,
    } as unknown as LessonRepository;
    const service = new LessonQueryService(
      db,
      new Pagination(
        new AppConfig({
          NODE_ENV: 'test',
          DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/t',
          APP_ORIGIN: 'https://test.example.invalid',
          CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
        }),
      ),
      new FixedClock(nowIso),
      lessons,
    );
    return service.detail(studentActor, LESSON_ID);
  };

  // 26h past ends_at -> past 24h teacher-no-show window, inside 7-day dispute window
  const stalePast = await runDetail(
    '2026-12-10T12:00:00.000Z',
    '2026-12-09T09:00:00.000Z',
    '2026-12-09T10:00:00.000Z',
  );
  assert.equal(stalePast.actions.can_report_teacher_no_show, false);
  assert.equal(stalePast.actions.can_open_dispute, true);
  assert.equal(stalePast.actions.dispute_window_ends_at, '2026-12-16T10:00:00.000Z');
  assert.equal(stalePast.actions.reschedule_block, 'INVALID_STATE');
  assert.equal(stalePast.actions.cancellation, null);

  // Future scheduled lesson -> neither action allowed
  const futureLesson = await runDetail(
    '2026-12-10T12:00:00.000Z',
    '2026-12-11T09:00:00.000Z',
    '2026-12-11T10:00:00.000Z',
  );
  assert.equal(futureLesson.actions.can_open_dispute, false);
});

test('FULL-ISS-03: DisputesService.createDispute accepts stale scheduled lesson past ends_at and rejects ongoing/future scheduled lesson', async () => {
  const makeService = (nowIso: string, startsAt: string, endsAt: string) => {
    const lessonRow = {
      id: LESSON_ID,
      enrollment_id: ENROLLMENT_ID,
      student_id: STUDENT_ID,
      teacher_id: TEACHER_ID,
      availability_id: AVAIL_ID,
      starts_at: startsAt,
      ends_at: endsAt,
      duration_minutes: 60,
      status: 'scheduled',
      lesson_kind: 'regular',
      meeting_url: null,
      cancellation_policy: null,
      cancellation_reason: null,
      cancelled_at: null,
      ended_at: null,
      version: 1,
      created_at: '2026-12-01T00:00:00.000Z',
      rescheduled_from_id: null,
      reschedule_count: 0,
      series_id: null,
    };
    let createdId = '';
    const tx: SqlClient = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM lesson_details')) return { rows: [lessonRow], rowCount: 1 };
        if (sql.includes('FROM enrollments WHERE id='))
          return { rows: [{ id: ENROLLMENT_ID }], rowCount: 1 };
        if (sql.includes('SELECT id FROM lesson_disputes')) return { rows: [], rowCount: 0 };
        if (sql.includes('INSERT INTO lesson_disputes')) {
          createdId = String(params?.[0] ?? '');
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM lesson_disputes d')) {
          return {
            rows: [
              {
                id: createdId,
                lesson_id: LESSON_ID,
                raised_by: STUDENT_ID,
                reason_code: 'teacher_absent',
                description: 'Giáo viên không vào lớp và chưa chốt buổi.',
                evidence_urls: [],
                status: 'open',
                resolution_note: null,
                resolved_by: null,
                resolved_at: null,
                credit_action: null,
                version: 1,
                created_at: nowIso,
                enrollment_id: ENROLLMENT_ID,
                lesson_starts_at: new Date(startsAt),
                lesson_ends_at: new Date(endsAt),
                lesson_status: 'scheduled',
                student_id: STUDENT_ID,
                student_display_name: 'Nguyễn Gia Bảo',
                teacher_id: TEACHER_ID,
                teacher_display_name: 'Cô Mai',
                course_title_snapshot: 'IELTS 1-1',
                raised_by_name: 'Nguyễn Gia Bảo',
                resolved_by_name: null,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM student_profiles') || sql.includes('FROM teacher_profiles')) {
          return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }], rowCount: 1 };
        }
        if (sql.includes('FROM users')) {
          return { rows: [{ email: 'teacher@example.invalid' }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
    } as unknown as SqlClient;

    const idem = {
      execute: async (
        _actor: Actor,
        _scope: string,
        _key: unknown,
        _input: unknown,
        fn: (client: SqlClient) => Promise<{ status: number; body: unknown }>,
      ) => (await fn(tx)).body,
    } as unknown as Idempotency;
    const availabilities = { lock: async () => undefined } as unknown as AvailabilityRepository;
    const lessons = {
      reference: async () => ({
        enrollment_id: ENROLLMENT_ID,
        availability_id: AVAIL_ID,
      }),
    } as unknown as LessonRepository;

    return new DisputesService(
      {} as Database,
      {} as Pagination,
      idem,
      new FixedClock(nowIso),
      availabilities,
      lessons,
    );
  };

  // Stale past scheduled lesson (ended 26h ago) -> succeeds!
  const staleSvc = makeService(
    '2026-12-10T12:00:00.000Z',
    '2026-12-09T09:00:00.000Z',
    '2026-12-09T10:00:00.000Z',
  );
  const created = (await staleSvc.createDispute(
    studentActor,
    LESSON_ID,
    {
      reason_code: 'teacher_absent',
      description: 'Giáo viên không vào lớp và chưa chốt buổi.',
      evidence_urls: [],
    },
    'idem-stale-1',
  )) as unknown as { status: string; reason_code: string };
  assert.equal(created.status, 'open');
  assert.equal(created.reason_code, 'teacher_absent');

  // Future scheduled lesson -> still rejected with INVALID_STATE
  const futureSvc = makeService(
    '2026-12-10T12:00:00.000Z',
    '2026-12-11T09:00:00.000Z',
    '2026-12-11T10:00:00.000Z',
  );
  await assert.rejects(
    () =>
      futureSvc.createDispute(
        studentActor,
        LESSON_ID,
        {
          reason_code: 'other',
          description: 'Chưa diễn ra.',
          evidence_urls: [],
        },
        'idem-future-1',
      ),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_STATE',
  );
});

test('FULL-ISS-16: buildInvoicePdfBuffer preserves full Vietnamese Unicode diacritics via /ActualText without ASCII stripping', () => {
  const buf = buildInvoicePdfBuffer({
    invoiceNumber: 'INV-20261210-66666666',
    issuedAt: '2026-12-10T10:30:00.000Z',
    buyerName: 'Nguyễn Gia Bảo',
    buyerAddress: 'Quận 1, TP. Hồ Chí Minh',
    courseTitle: 'Tiếng Anh Giao Tiếp 1–1 Chuyên Sâu',
    creditUnits: 12,
    grossAmountVnd: 1_200_000,
    discountVnd: 120_000,
    paidAmountVnd: 1_080_000,
    voucherCode: 'UATFULL2026',
    paymentMethod: 'bank_transfer',
    paymentReference: 'UAT-PAY-001',
  });

  const latin1 = buf.toString('latin1');
  assert.ok(latin1.startsWith('%PDF-1.4\n'));
  assert.ok(latin1.trimEnd().endsWith('%%EOF'));

  const actualTexts = extractCertificatePdfActualText(buf);
  assert.ok(actualTexts.length > 0, 'Invoice PDF must include UTF-16BE /ActualText spans');
  const joined = actualTexts.join('\n');
  assert.ok(joined.includes('Nguyễn Gia Bảo'), `Expected accented buyer name, got: ${joined}`);
  assert.ok(
    joined.includes('Tiếng Anh Giao Tiếp 1–1 Chuyên Sâu'),
    `Expected accented course title, got: ${joined}`,
  );
  assert.ok(joined.includes('Quận 1, TP. Hồ Chí Minh'));
  assert.ok(joined.includes('INV-20261210-66666666'));

  // Exact Helvetica-Bold AFM metrics: bold digits keep regular advance width (556/1000 em), preventing right-align drift
  assert.equal(
    measureUnicodeLineWidth('4,320,000 VND', 12, true),
    measureUnicodeLineWidth('4,800,000 VND', 12, false),
  );
  // Bold lowercase 'n' (611) > regular 'n' (556) and bold 'i' (278) > regular 'i' (222)
  assert.ok(
    measureUnicodeLineWidth('Nguyễn Thị Minh Phượng', 12, true) >
      measureUnicodeLineWidth('Nguyễn Thị Minh Phượng', 12, false),
  );

  // Long Vietnamese names/addresses wrap cleanly and certificate CEFR auto-fits within its 158pt column
  const wrapped = wrapUnicodeLines(
    'Số 123 Đường Nguyễn Huệ, Phường Bến Nghé, Quận 1, Thành phố Hồ Chí Minh, Việt Nam',
    300,
    10.5,
    false,
    3,
  );
  assert.ok(wrapped.length >= 2);
  for (const line of wrapped) {
    assert.ok(measureUnicodeLineWidth(line, 10.5, false) <= 300.5);
  }

  const fittedCefr = fitUnicodeFontSize('B2 Upper-Intermediate', 158, 17, 10.5, true);
  assert.ok(fittedCefr < 17);
  assert.ok(measureUnicodeLineWidth('B2 Upper-Intermediate', fittedCefr, true) <= 158.5);

  const certBuf = buildCertificatePdfBuffer({
    certificateCode: 'CERT-2026-VN001',
    studentName: 'Nguyễn Thị Minh Phượng · Đặng Vũ Hoàng Ẩn',
    courseTitle: 'Tiếng Anh Giao Tiếp Ứng Dụng & Luyện Thi IELTS Chuyên Sâu 1-1',
    cefrAchieved: 'B2 Upper-Intermediate',
    issuedAt: '2026-12-11T02:30:00.000Z',
    totalStudyHours: 36.5,
  });
  const certTexts = extractCertificatePdfActualText(certBuf).join('\n');
  assert.ok(certTexts.includes('Nguyễn Thị Minh Phượng · Đặng Vũ Hoàng Ẩn'));
  assert.ok(certTexts.includes('B2 Upper-Intermediate'));
});

test('FULL-ISS-18: validateRubricGradingOutput preserves >200-char corrections up to 400 chars and truncates cleanly at word boundary with ellipsis', () => {
  const q: ExamQuestionRecord = {
    id: '99999999-9999-4999-8999-999999999901',
    order_index: 1,
    skill: 'speaking',
    question_type: 'essay',
    passage: null,
    prompt: 'Describe something you bought recently.',
    options: [],
    correct_answer: null,
    explanation: '',
    points: 9,
    rubric: buildDefaultRubricForQuestion('speaking', 'ielts', 9),
    topics: ['Shopping'],
  };

  const midLengthCorrection =
    'I would like to tell you about whether you have bought something beneficial for your daily routine, such as a noise-cancelling headset that genuinely helps me concentrate during online classes and evening reading sessions.';
  assert.ok(midLengthCorrection.length > 200 && midLengthCorrection.length < 300);

  const oversizedCorrection =
    'In contemporary urban environments, many consumers carefully evaluate whether they have bought something genuinely durable and environmentally sustainable before making a major purchase, because high-quality electronics and ergonomic furniture not only improve daily productivity at home and work but also significantly reduce unnecessary electronic waste across multiple consecutive years of practical everyday ownership and usage.';
  assert.ok(oversizedCorrection.length > 400);

  const res = validateRubricGradingOutput(
    {
      awarded_points: 6.5,
      comment: 'Diễn đạt rõ ý, cần mở rộng cấu trúc câu phức.',
      criterion_scores: [],
      strengths: ['Trả lời đúng trọng tâm'],
      improvements: ['Bổ sung ví dụ cụ thể'],
      highlighted_errors: [
        {
          quote: 'I bought something good',
          correction: midLengthCorrection,
          explanation: 'Mở rộng diễn đạt tự nhiên hơn.',
          category: 'vocabulary',
        },
        {
          quote: 'People buy things',
          correction: oversizedCorrection,
          explanation: 'Diễn đạt học thuật hơn.',
          category: 'coherence',
        },
      ],
    },
    q,
    { hasAudio: false, examTrack: 'ielts' },
  );

  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.data.highlighted_errors[0]?.correction, midLengthCorrection);

  const trimmed = res.data.highlighted_errors[1]?.correction ?? '';
  assert.ok(trimmed.length <= 400, `Expected <= 400 chars, got ${trimmed.length}`);
  assert.ok(trimmed.endsWith('…'), `Expected ellipsis ending, got: ${trimmed}`);
  // Must NOT cut mid-word (character right before ellipsis must end a full word from oversizedCorrection)
  const withoutEllipsis = trimmed.slice(0, -1);
  const nextCharInSource = oversizedCorrection[withoutEllipsis.length];
  assert.ok(
    nextCharInSource === ' ' || nextCharInSource === ',' || nextCharInSource === '.',
    `Cut mid-word: "...${withoutEllipsis.slice(-15)}" followed by "${nextCharInSource}"`,
  );
});

test('FULL-ISS-19: AdmissionsService.list includes counts_by_status across all statuses even when filtered to pending', async () => {
  const db = {
    query: async (sql: string) => {
      if (sql.includes('GROUP BY status')) {
        return {
          rows: [
            { status: 'pending', count: 2 },
            { status: 'needs_information', count: 3 },
            { status: 'accepted', count: 5 },
            { status: 'rejected', count: 1 },
          ],
          rowCount: 4,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Database;

  const config = new AppConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/t',
    APP_ORIGIN: 'https://test.example.invalid',
    CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
  });
  const service = new AdmissionsService(
    db,
    new Pagination(config),
    {} as PasswordHasher,
    {} as UserRepository,
    config,
    new FixedClock('2026-12-10T10:00:00.000Z'),
  );

  const page = (await service.list(adminActor, { status: 'pending', limit: 25 })) as {
    items: unknown[];
    next_cursor: string | null;
    counts_by_status?: Record<string, number>;
  };

  assert.deepEqual(page.counts_by_status, {
    pending: 2,
    needs_information: 3,
    accepted: 5,
    rejected: 1,
  });
});

test('FULL-ISS-13: AuditRepository.list joins users to expose actor_display_name and auditOutput accepts it', async () => {
  let capturedSql = '';
  const sqlClient: SqlClient = {
    query: async (sql: string) => {
      capturedSql = sql;
      return {
        rows: [
          {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            actor_id: ADMIN_ID,
            actor_display_name: 'Quản trị viên',
            action: 'support_ticket.updated',
            entity_type: 'support_ticket',
            entity_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            trace_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            safe_metadata: {},
            created_at: '2026-12-10T10:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    },
  } as unknown as SqlClient;

  const repo = new AuditRepository();
  const rows = await repo.list(
    sqlClient,
    { from: '2026-12-01T00:00:00.000Z', to: '2026-12-11T00:00:00.000Z' },
    25,
    null,
  );
  assert.match(capturedSql, /LEFT JOIN users/i);
  assert.equal(
    (rows[0] as { actor_display_name?: string | null }).actor_display_name,
    'Quản trị viên',
  );

  const parsed = auditOutput.parse(rows[0]);
  assert.equal(
    (parsed as { actor_display_name?: string | null }).actor_display_name,
    'Quản trị viên',
  );
});
