import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import {
  anonymizeReviewerName,
  QualityService,
} from '../../apps/api/src/modules/learning/application/quality.service';
import type { QualityRepository } from '../../apps/api/src/modules/learning/infrastructure/quality.repository';
import { feedbackInput } from '../../apps/api/src/modules/learning/presentation/quality.contract';

const BASE_DEV_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
  APP_ORIGIN: 'https://localhost:8443',
  CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
};

test('M-P1-08 & Gap 2.2: feedbackInput accepts optional is_public and anonymizeReviewerName protects student identity', () => {
  const parsed = feedbackInput.parse({
    satisfaction: 5,
    content_fit: 5,
    comment: 'Thầy giảng rất dễ hiểu',
    is_public: true,
  });
  assert.equal((parsed as { is_public?: boolean }).is_public, true);

  assert.equal(anonymizeReviewerName('Nguyễn Văn An'), 'An N.');
  assert.equal(anonymizeReviewerName('Trần Lan'), 'Lan T.');
  assert.equal(anonymizeReviewerName('Minh'), 'M.');
  assert.equal(anonymizeReviewerName('   '), 'Học viên');
});

test('M-P1-08: QualityService.submit locks teacher_profiles FOR NO KEY UPDATE, saves is_public, and transactionally calls syncTeacherRating', async () => {
  const lessonId = '11111111-1111-4111-8111-111111111111';
  const enrollmentId = '22222222-2222-4222-8222-222222222222';
  const studentId = '33333333-3333-4333-8333-333333333333';
  const teacherId = '44444444-4444-4444-8444-444444444444';
  const now = new Date('2026-12-09T12:00:00.000Z');
  const student: Actor = {
    id: studentId,
    email: 's@example.invalid',
    roles: ['student'],
    permissions: [],
    display_name: 'Nguyễn Văn An',
    session_id: 's1',
    csrf_token_hash: 'h1',
    must_change_password: false,
  };

  let teacherLockMode: string | undefined;
  let createdIsPublic: boolean | undefined;
  const syncedTeachers: string[] = [];

  const tx: SqlClient = {
    query: async <T extends object>(sql: string) => {
      if (sql.includes('FROM lesson_details')) {
        return {
          rows: [
            {
              id: lessonId,
              enrollment_id: enrollmentId,
              student_id: studentId,
              teacher_id: teacherId,
              availability_id: '55555555-5555-4555-8555-555555555555',
              starts_at: new Date('2026-12-09T10:00:00.000Z'),
              ends_at: new Date('2026-12-09T11:00:00.000Z'),
              duration_minutes: 60,
              status: 'completed',
              lesson_kind: 'regular',
              meeting_url: null,
              cancellation_policy: null,
              cancellation_reason: null,
              cancelled_at: null,
              ended_at: new Date('2026-12-09T11:00:00.000Z'),
              version: 2,
              created_at: now,
              rescheduled_from_id: null,
              reschedule_count: 0,
              series_id: null,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  const fakeDb = {
    transaction: async <T>(work: (t: SqlClient) => Promise<T>) => work(tx),
  } as unknown as Database;

  const fakeRepo = {
    teacherExists: async (_t: SqlClient, _tid: string, lock?: string) => {
      teacherLockMode = lock;
      return true;
    },
    feedback: async () => undefined,
    create: async (
      _t: SqlClient,
      lid: string,
      sat: number,
      fit: number,
      comment: string,
      at: Date,
      isPublic?: boolean,
    ) => {
      createdIsPublic = isPublic;
      return {
        lesson_id: lid,
        satisfaction: sat,
        content_fit: fit,
        comment,
        is_public: isPublic ?? false,
        created_at: at,
      };
    },
    syncTeacherRating: async (_t: SqlClient, tid: string) => {
      syncedTeachers.push(tid);
    },
  } as unknown as QualityRepository;

  const service = new QualityService(
    fakeDb,
    { now: () => now } as Clock,
    fakeRepo,
    new Pagination(new AppConfig(BASE_DEV_ENV)),
  );

  const res = await service.submit(student, lessonId, {
    satisfaction: 5,
    content_fit: 5,
    comment: 'Buổi học rất hiệu quả!',
  });

  assert.equal(teacherLockMode, 'FOR NO KEY UPDATE');
  assert.equal(createdIsPublic, true, 'Non-empty comment defaults is_public=true');
  assert.deepEqual(syncedTeachers, [teacherId]);
  assert.equal((res as { is_public?: boolean }).is_public, true);
});

test('Gap 2.2: QualityService.publicTeacherReviews returns anonymized verified reviews for listed+approved teacher and 404 for unlisted/unapproved teacher', async () => {
  const teacherId = '44444444-4444-4444-8444-444444444444';
  const unlistedTeacherId = '55555555-5555-4555-8555-555555555555';
  const cfg = new AppConfig(BASE_DEV_ENV);

  const fakeRepo = {
    findPublicTeacherRating: async (_sql: SqlClient, tid: string) => {
      if (tid === teacherId) {
        return { user_id: teacherId, avg_rating: 4.9, review_count: 2 };
      }
      return null;
    },
    listPublicReviews: async () => [
      {
        id: '11111111-1111-4111-8111-111111111111',
        student_name: 'Nguyễn Thị Mai',
        satisfaction: 5,
        content_fit: 5,
        comment: 'Giáo viên sửa phát âm rất chi tiết.',
        created_at: '2026-12-09T11:30:00.000000Z',
      },
    ],
  } as unknown as QualityRepository;

  const fakeDb = {
    transaction: async <T>(work: (t: SqlClient) => Promise<T>) =>
      work({ query: async () => ({ rows: [], rowCount: 0 }) }),
  } as unknown as Database;

  const service = new QualityService(fakeDb, new Clock(), fakeRepo, new Pagination(cfg));

  await assert.rejects(
    () =>
      (
        service as unknown as {
          publicTeacherReviews: (tid: string, q: { limit: number }) => Promise<unknown>;
        }
      ).publicTeacherReviews(unlistedTeacherId, { limit: 10 }),
    (err: { status?: number }) => err.status === 404,
  );

  const page = await (
    service as unknown as {
      publicTeacherReviews: (
        tid: string,
        q: { limit: number },
      ) => Promise<{
        teacher_id: string;
        avg_rating: number | null;
        review_count: number;
        items: Array<{ reviewer_name: string; satisfaction: number; comment: string }>;
        next_cursor: string | null;
      }>;
    }
  ).publicTeacherReviews(teacherId, { limit: 10 });

  assert.equal(page.teacher_id, teacherId);
  assert.equal(page.avg_rating, 4.9);
  assert.equal(page.review_count, 2);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0]?.reviewer_name, 'Mai N.');
  assert.equal(page.items[0]?.satisfaction, 5);
});
