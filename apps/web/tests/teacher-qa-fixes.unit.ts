import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { clearSessionToken } from '../src/api';
import { teacherBreadcrumb } from '../src/teacher-schedule-data';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = new URL('../src/' + specifier.slice(2), import.meta.url).href;
      return nextResolve(target, context);
    }
    return nextResolve(specifier, context);
  },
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
const planWorkspaceModule = await import('../src/plan-workspace');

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

test('PR-46: per-key invalidation does not abort active in-flight subscribers while session reset still aborts', async (t) => {
  clearSessionToken();
  const { fetchLessonLearningGoals, invalidateLessonLearningGoals } =
    activityGoalsModule as unknown as {
      fetchLessonLearningGoals: (
        lessonId: string,
        signal?: AbortSignal,
      ) => Promise<{ version: number; available_items: Array<{ id: string }> }>;
      invalidateLessonLearningGoals: (lessonId?: string) => void;
    };
  const { fetchEnrollmentAiConsent, invalidateEnrollmentAiConsent } =
    aiConsentModule as unknown as {
      fetchEnrollmentAiConsent: (
        enrollmentId: string,
        signal?: AbortSignal,
      ) => Promise<{ allowed: boolean; version: number }>;
      invalidateEnrollmentAiConsent: (enrollmentId?: string) => void;
    };

  let goalCalls = 0;
  let consentCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input === '/api/v1/lessons/lesson-inflight/learning-goals') {
      goalCalls += 1;
      const version = goalCalls;
      return new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(
            new Response(
              JSON.stringify({
                version,
                can_edit: true,
                source: null,
                items: [],
                available_items: [],
              }),
              { status: 200 },
            ),
          );
        }, 20);
        init?.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    }
    if (input === '/api/v1/enrollments/enr-inflight/ai-consent') {
      consentCalls += 1;
      const version = consentCalls;
      return new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(
            new Response(
              JSON.stringify({
                allowed: true,
                explicitly_set: true,
                ai_enabled: true,
                can_update: true,
                updated_at: null,
                version,
              }),
              { status: 200 },
            ),
          );
        }, 20);
        init?.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  try {
    const pendingGoals = fetchLessonLearningGoals('lesson-inflight', new AbortController().signal);
    invalidateLessonLearningGoals('lesson-inflight');
    const [goalsFirst, goalsSecond] = await Promise.all([
      pendingGoals,
      fetchLessonLearningGoals('lesson-inflight', new AbortController().signal),
    ]);
    assert.equal(goalCalls, 2);
    assert.equal(goalsFirst.version, 1);
    assert.equal(goalsSecond.version, 2);

    const pendingConsent = fetchEnrollmentAiConsent('enr-inflight', new AbortController().signal);
    invalidateEnrollmentAiConsent('enr-inflight');
    const [consentFirst, consentSecond] = await Promise.all([
      pendingConsent,
      fetchEnrollmentAiConsent('enr-inflight', new AbortController().signal),
    ]);
    assert.equal(consentCalls, 2);
    assert.equal(consentFirst.version, 1);
    assert.equal(consentSecond.version, 2);

    // Per-key invalidation followed by session clear must still abort the detached in-flight request.
    clearSessionToken();
    const detachedGoals = fetchLessonLearningGoals('lesson-inflight', new AbortController().signal);
    const detachedConsent = fetchEnrollmentAiConsent('enr-inflight', new AbortController().signal);
    invalidateLessonLearningGoals('lesson-inflight');
    invalidateEnrollmentAiConsent('enr-inflight');
    clearSessionToken();
    await assert.rejects(detachedGoals, { name: 'AbortError' });
    await assert.rejects(detachedConsent, { name: 'AbortError' });

    // Session-wide clear still aborts in-flight calls.
    clearSessionToken();
    const abortedGoals = fetchLessonLearningGoals('lesson-inflight', new AbortController().signal);
    const abortedConsent = fetchEnrollmentAiConsent('enr-inflight', new AbortController().signal);
    clearSessionToken();
    await assert.rejects(abortedGoals, { name: 'AbortError' });
    await assert.rejects(abortedConsent, { name: 'AbortError' });
  } finally {
    clearSessionToken();
  }
});

test('PR-46: reconcilePlansWithRecent keeps newly saved or upgraded plan visible during reload', () => {
  const reconcilePlansWithRecent = (
    planWorkspaceModule as unknown as {
      reconcilePlansWithRecent: (
        plans: Array<{ id: string; enrollment_id: string; version: number; status: string }>,
        recent: { id: string; enrollment_id: string; version: number; status: string } | undefined,
        enrollmentId: string,
      ) => Array<{ id: string; enrollment_id: string; version: number; status: string }>;
    }
  ).reconcilePlansWithRecent;

  assert.equal(typeof reconcilePlansWithRecent, 'function');
  const existing = { id: 'plan-1', enrollment_id: 'enr-1', version: 1, status: 'draft' };
  const newlyCreated = { id: 'plan-2', enrollment_id: 'enr-1', version: 1, status: 'draft' };
  assert.deepEqual(reconcilePlansWithRecent([existing], newlyCreated, 'enr-1'), [
    newlyCreated,
    existing,
  ]);
  const upgraded = { id: 'plan-1', enrollment_id: 'enr-1', version: 2, status: 'draft' };
  assert.deepEqual(reconcilePlansWithRecent([existing], upgraded, 'enr-1'), [upgraded]);
  // Do not downgrade when reload already returned a newer version.
  const newerOnServer = { id: 'plan-1', enrollment_id: 'enr-1', version: 3, status: 'published' };
  assert.deepEqual(reconcilePlansWithRecent([newerOnServer], upgraded, 'enr-1'), [newerOnServer]);
  // Ignore recent plans from another enrollment.
  assert.deepEqual(reconcilePlansWithRecent([existing], newlyCreated, 'enr-other'), [existing]);

  // Publishing a draft replaces its status immediately and retires previously published sibling plans.
  const prevPublished = { id: 'plan-old', enrollment_id: 'enr-1', version: 2, status: 'published' };
  const newlyPublished = { id: 'plan-1', enrollment_id: 'enr-1', version: 2, status: 'published' };
  assert.deepEqual(reconcilePlansWithRecent([existing, prevPublished], newlyPublished, 'enr-1'), [
    newlyPublished,
    { ...prevPublished, status: 'retired' },
  ]);
});

test('PR-46: plan publish and teacher lesson status actions invalidate lesson learning goals', () => {
  const webSrc = path.resolve(import.meta.dirname, '..', 'src');
  const planWorkspaceSrc = readFileSync(path.join(webSrc, 'plan-workspace.tsx'), 'utf8');
  assert.match(planWorkspaceSrc, /invalidateLessonLearningGoals\(\)/);
  assert.match(planWorkspaceSrc, /const published = await action\.send<Plan>/);
  assert.match(planWorkspaceSrc, /setRecentPlan\(published\)/);

  const teacherLessonSrc = readFileSync(path.join(webSrc, 'teacher-lesson.tsx'), 'utf8');
  assert.match(
    teacherLessonSrc,
    /<StaffLessonScheduleActions[\s\S]*?onChanged=\{\(next\)\s*=>\s*\{[\s\S]*?invalidateLessonLearningGoals\(lesson\.id\)/,
  );
});

test('PR-46: global AI settings invalidation clears all AI consent caches without aborting mounted requests', async (t) => {
  clearSessionToken();
  const { fetchEnrollmentAiConsent, invalidateEnrollmentAiConsent } =
    aiConsentModule as unknown as {
      fetchEnrollmentAiConsent: (
        enrollmentId: string,
        signal?: AbortSignal,
      ) => Promise<{ allowed: boolean; version: number }>;
      invalidateEnrollmentAiConsent: (
        enrollmentId?: string,
        options?: { abortInFlight?: boolean },
      ) => void;
    };

  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input === '/api/v1/enrollments/enr-global/ai-consent') {
      calls += 1;
      const version = calls;
      return new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(
            new Response(
              JSON.stringify({
                allowed: true,
                explicitly_set: true,
                ai_enabled: true,
                can_update: true,
                updated_at: null,
                version,
              }),
              { status: 200 },
            ),
          );
        }, 20);
        init?.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  try {
    // Clearing global AI consent cache with abortInFlight: false clears cached entries and
    // lets an in-flight subscriber resolve, while forcing a subsequent call to fetch fresh data.
    const firstInFlight = fetchEnrollmentAiConsent('enr-global', new AbortController().signal);
    invalidateEnrollmentAiConsent(undefined, { abortInFlight: false });
    const [firstResult, secondResult] = await Promise.all([
      firstInFlight,
      fetchEnrollmentAiConsent('enr-global', new AbortController().signal),
    ]);
    assert.equal(firstResult.version, 1);
    assert.equal(secondResult.version, 2);
    assert.equal(calls, 2);

    // Warm cache cleared even if global invalidate ran while idle, forcing a fresh network read.
    const cachedThird = await fetchEnrollmentAiConsent('enr-global', new AbortController().signal);
    assert.equal(cachedThird.version, 2);
    invalidateEnrollmentAiConsent(undefined, { abortInFlight: false });
    const fourth = await fetchEnrollmentAiConsent('enr-global', new AbortController().signal);
    assert.equal(fourth.version, 3);
    assert.equal(calls, 3);

    // Detached in-flight fetch from abortInFlight: false is still aborted by full session reset.
    clearSessionToken();
    const pending = fetchEnrollmentAiConsent('enr-global', new AbortController().signal);
    invalidateEnrollmentAiConsent(undefined, { abortInFlight: false });
    clearSessionToken();
    await assert.rejects(pending, { name: 'AbortError' });
  } finally {
    clearSessionToken();
  }

  const webSrc = path.resolve(import.meta.dirname, '..', 'src');
  const aiSettingsSrc = readFileSync(path.join(webSrc, 'admin', 'admin-ai-settings.tsx'), 'utf8');
  assert.match(
    aiSettingsSrc,
    /function applyServerSettings\([\s\S]*?invalidateEnrollmentAiConsent\(undefined,\s*\{\s*abortInFlight:\s*false\s*\}\)/,
  );
});
