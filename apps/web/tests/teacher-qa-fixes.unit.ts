import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { clearSessionToken } from '../src/api';
import { teacherBreadcrumb } from '../src/teacher-schedule-data';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', shortCircuit: true, source: '' };
    }
    return nextLoad(url, context);
  },
});

const teacherRosterModule = await import('../src/teacher-roster');
const activityGoalsModule = await import('../src/activity-goals');
const aiConsentModule = await import('../src/ai-consent');
const supportTicketsModule = await import('../src/support-tickets');

test('BUG-04: teacherBreadcrumb returns sectionHref matching each section while keeping section/page intact', () => {
  const hocVien = teacherBreadcrumb('/teacher/hoc-vien') as {
    section: string;
    page: string;
    sectionHref?: string;
  };
  assert.equal(hocVien.section, 'Học viên');
  assert.equal(hocVien.page, 'Hồ sơ học viên');
  assert.equal(hocVien.sectionHref, '/teacher/hoc-vien');

  const assignmentDetail = teacherBreadcrumb('/teacher/hoc-vien/bai-tap/123') as {
    section: string;
    page: string;
    sectionHref?: string;
  };
  assert.equal(assignmentDetail.section, 'Học viên');
  assert.equal(assignmentDetail.page, 'Chi tiết bài tập');
  assert.equal(assignmentDetail.sectionHref, '/teacher/hoc-vien');

  const support = teacherBreadcrumb('/teacher/ho-tro') as {
    section: string;
    page: string;
    sectionHref?: string;
  };
  assert.equal(support.section, 'Vận hành');
  assert.equal(support.page, 'Hỗ trợ');
  assert.equal(support.sectionHref, '/teacher/tac-vu-ai');

  const profile = teacherBreadcrumb('/teacher/thong-tin') as {
    section: string;
    page: string;
    sectionHref?: string;
  };
  assert.equal(profile.section, 'Tài khoản');
  assert.equal(profile.page, 'Thông tin cá nhân');
  assert.equal(profile.sectionHref, '/teacher/thong-tin');

  const root = teacherBreadcrumb('/teacher') as {
    section: string;
    page: string;
    sectionHref?: string;
  };
  assert.equal(root.section, 'Giảng dạy');
  assert.equal(root.page, 'Lịch dạy');
  assert.equal(root.sectionHref, '/teacher');
});

test('BUG-05: formatRosterRemainingUnits separates available units from booked units', () => {
  const formatRosterRemainingUnits = (
    teacherRosterModule as unknown as {
      formatRosterRemainingUnits: (availableUnits: number, bookedUnits: number) => string;
    }
  ).formatRosterRemainingUnits;

  assert.equal(typeof formatRosterRemainingUnits, 'function');
  assert.equal(formatRosterRemainingUnits(9, 1), 'Còn 9 buổi · 1 đã đặt');
  assert.notEqual(formatRosterRemainingUnits(9, 1), 'Còn 10 buổi');
  assert.equal(formatRosterRemainingUnits(5, 0), 'Còn 5 buổi');
  assert.equal(formatRosterRemainingUnits(0, 1), 'Còn 0 buổi · 1 đã đặt');
});

test('BUG-12: fetchLessonLearningGoals deduplicates concurrent calls and clears on invalidation or session reset', async (t) => {
  clearSessionToken();
  const fetchLessonLearningGoals = (
    activityGoalsModule as unknown as {
      fetchLessonLearningGoals: (
        lessonId: string,
        signal?: AbortSignal,
      ) => Promise<{ version: number; available_items: Array<{ id: string }> }>;
    }
  ).fetchLessonLearningGoals;
  const invalidateLessonLearningGoals = (
    activityGoalsModule as unknown as {
      invalidateLessonLearningGoals: (lessonId?: string) => void;
    }
  ).invalidateLessonLearningGoals;

  assert.equal(typeof fetchLessonLearningGoals, 'function');
  assert.equal(typeof invalidateLessonLearningGoals, 'function');

  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    if (input === '/api/v1/lessons/lesson-1/learning-goals') {
      calls += 1;
      const version = calls;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return new Response(
        JSON.stringify({
          version,
          can_edit: true,
          source: null,
          items: [],
          available_items: [{ id: `goal-${version}`, objective: 'Test', plan_revision: 1 }],
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  try {
    const [r1, r2, r3] = await Promise.all([
      fetchLessonLearningGoals('lesson-1', new AbortController().signal),
      fetchLessonLearningGoals('lesson-1', new AbortController().signal),
      fetchLessonLearningGoals('lesson-1', new AbortController().signal),
    ]);
    assert.equal(calls, 1);
    assert.equal(r1.version, 1);
    assert.deepEqual(r1, r2);
    assert.deepEqual(r2, r3);

    invalidateLessonLearningGoals('lesson-1');
    const r4 = await fetchLessonLearningGoals('lesson-1', new AbortController().signal);
    assert.equal(calls, 2);
    assert.equal(r4.version, 2);

    clearSessionToken();
    const r5 = await fetchLessonLearningGoals('lesson-1', new AbortController().signal);
    assert.equal(calls, 3);
    assert.equal(r5.version, 3);
  } finally {
    clearSessionToken();
  }
});

test('BUG-12: fetchEnrollmentAiConsent deduplicates concurrent calls and clears on invalidation or session reset', async (t) => {
  clearSessionToken();
  const fetchEnrollmentAiConsent = (
    aiConsentModule as unknown as {
      fetchEnrollmentAiConsent: (
        enrollmentId: string,
        signal?: AbortSignal,
      ) => Promise<{ allowed: boolean; version: number }>;
    }
  ).fetchEnrollmentAiConsent;
  const invalidateEnrollmentAiConsent = (
    aiConsentModule as unknown as {
      invalidateEnrollmentAiConsent: (enrollmentId?: string) => void;
    }
  ).invalidateEnrollmentAiConsent;

  assert.equal(typeof fetchEnrollmentAiConsent, 'function');
  assert.equal(typeof invalidateEnrollmentAiConsent, 'function');

  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    if (input === '/api/v1/enrollments/enr-1/ai-consent') {
      calls += 1;
      const version = calls;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return new Response(
        JSON.stringify({
          allowed: true,
          explicitly_set: true,
          ai_enabled: true,
          can_update: true,
          updated_at: null,
          version,
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  try {
    const [c1, c2, c3] = await Promise.all([
      fetchEnrollmentAiConsent('enr-1', new AbortController().signal),
      fetchEnrollmentAiConsent('enr-1', new AbortController().signal),
      fetchEnrollmentAiConsent('enr-1', new AbortController().signal),
    ]);
    assert.equal(calls, 1);
    assert.equal(c1.version, 1);
    assert.deepEqual(c1, c2);
    assert.deepEqual(c2, c3);

    invalidateEnrollmentAiConsent('enr-1');
    const c4 = await fetchEnrollmentAiConsent('enr-1', new AbortController().signal);
    assert.equal(calls, 2);
    assert.equal(c4.version, 2);

    clearSessionToken();
    const c5 = await fetchEnrollmentAiConsent('enr-1', new AbortController().signal);
    assert.equal(calls, 3);
    assert.equal(c5.version, 3);
  } finally {
    clearSessionToken();
  }
});

test('BUG-12: shouldReloadTicketDetailAfterCreate avoids duplicate detail reload when selection changes', () => {
  const shouldReloadTicketDetailAfterCreate = (
    supportTicketsModule as unknown as {
      shouldReloadTicketDetailAfterCreate: (
        previousSelectedId: string,
        createdId: string,
      ) => boolean;
    }
  ).shouldReloadTicketDetailAfterCreate;

  assert.equal(typeof shouldReloadTicketDetailAfterCreate, 'function');
  assert.equal(shouldReloadTicketDetailAfterCreate('ticket-1', 'ticket-2'), false);
  assert.equal(shouldReloadTicketDetailAfterCreate('', 'ticket-2'), false);
  assert.equal(shouldReloadTicketDetailAfterCreate('ticket-1', 'ticket-1'), true);
});
