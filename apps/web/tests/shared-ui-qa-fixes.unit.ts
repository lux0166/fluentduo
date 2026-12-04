import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import type { Lesson } from '../src/api';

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
    if (url.endsWith('/motion-settings.tsx')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export function MotionSettings() { return null; }',
      };
    }
    return nextLoad(url, context);
  },
});

const { BUILT_IN_FEEDBACK_SNIPPETS } = await import('../src/feedback-snippets-presets');
const { notificationPreferenceOptions } = await import('../src/notification-preferences-card');
const { localizeRubricCriterionDescription, localizeRubricCriterionTitle } =
  await import('../src/rubric-catalog');
const { classifyLessonStatus } = await import('../src/teacher-schedule-data');
const { LessonRow, Notice, resolveNoticeVariant } = await import('../src/ui');
const { resolveScheduleRowStatus } = await import('../src/teacher-schedule');
const { PublicStatus } = await import('../src/public-page');

function makeLesson(overrides: Partial<Lesson> = {}): Lesson {
  return {
    id: 'lesson-1',
    enrollment_id: 'enroll-1',
    teacher_id: 'teacher-1',
    student_id: 'student-1',
    availability_id: 'avail-1',
    starts_at: '2026-12-01T02:00:00.000Z',
    ends_at: '2026-12-01T03:00:00.000Z',
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: 'https://meet.example.com/room-1',
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: '2026-11-30T00:00:00.000Z',
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    ...overrides,
  };
}

test('BUG-06: resolveScheduleRowStatus aligns past-due and future scheduled lessons with classifyLessonStatus', () => {
  assert.equal(
    typeof resolveScheduleRowStatus,
    'function',
    'Expected resolveScheduleRowStatus to be exported from teacher-schedule.tsx',
  );

  const pastDueLesson = makeLesson({
    starts_at: '2026-12-01T02:00:00.000Z',
    ends_at: '2026-12-01T03:00:00.000Z',
    status: 'scheduled',
    meeting_url: 'https://meet.example.com/room-1',
  });
  const afterEndMs = Date.parse('2026-12-01T04:00:00.000Z');
  assert.equal(classifyLessonStatus(pastDueLesson, afterEndMs), 'needs_attention');
  assert.deepEqual(resolveScheduleRowStatus(pastDueLesson, afterEndMs), {
    label: 'Cần xử lý',
    tone: 'warning',
  });

  const futureLesson = makeLesson({
    starts_at: '2026-12-10T02:00:00.000Z',
    ends_at: '2026-12-10T03:00:00.000Z',
    status: 'scheduled',
    meeting_url: 'https://meet.example.com/room-2',
  });
  const beforeStartMs = Date.parse('2026-12-01T04:00:00.000Z');
  assert.equal(classifyLessonStatus(futureLesson, beforeStartMs), 'scheduled');
  assert.deepEqual(resolveScheduleRowStatus(futureLesson, beforeStartMs), {
    label: 'Đã đặt',
    tone: 'info',
  });

  const rowHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(LessonRow, {
        lesson: pastDueLesson,
        name: 'Nguyễn Văn A',
        statusOverride: resolveScheduleRowStatus(pastDueLesson, afterEndMs),
      }),
    ),
  );
  assert.ok(rowHtml.includes('Cần xử lý'), 'LessonRow should render overridden label Cần xử lý');
  assert.equal(rowHtml.includes('Đã đặt'), false, 'LessonRow should not render stale Đã đặt');
});

test('BUG-15: resolveNoticeVariant and Notice render distinct warning/info/error/success variants', () => {
  assert.equal(
    typeof resolveNoticeVariant,
    'function',
    'Expected resolveNoticeVariant to be exported from ui.tsx',
  );
  assert.equal(resolveNoticeVariant({}), 'success');
  assert.equal(resolveNoticeVariant({ error: true }), 'error');
  assert.equal(resolveNoticeVariant({ error: true, variant: 'warning' }), 'error');
  assert.equal(resolveNoticeVariant({ variant: 'warning' }), 'warning');
  assert.equal(resolveNoticeVariant({ variant: 'info' }), 'info');

  const warningHtml = renderToStaticMarkup(
    createElement(Notice, { variant: 'warning', children: 'Chờ thẩm định' }),
  );
  assert.ok(warningHtml.includes('Chờ thẩm định'));
  assert.ok(warningHtml.includes('role="status"'));
  assert.equal(
    warningHtml.includes('notice-success'),
    false,
    'Warning Notice must not use notice-success class',
  );
  assert.equal(
    warningHtml.includes('status-success'),
    false,
    'Warning Notice must not use status-success styling',
  );
  assert.ok(
    warningHtml.includes('notice-warning') && warningHtml.includes('status-warning'),
    'Warning Notice should render warning styling',
  );

  const infoHtml = renderToStaticMarkup(
    createElement(Notice, { variant: 'info', children: 'Thông tin' }),
  );
  assert.ok(infoHtml.includes('notice-info') && infoHtml.includes('status-info'));
  assert.equal(infoHtml.includes('notice-success'), false);
});

test('BUG-16: notificationPreferenceOptions adapts billing copy for teacher vs student', () => {
  assert.equal(
    typeof notificationPreferenceOptions,
    'function',
    'Expected notificationPreferenceOptions to be exported from notification-preferences-card.tsx',
  );

  const teacherOptions = notificationPreferenceOptions('teacher');
  const teacherBilling = teacherOptions.find((item) => item.key === 'email_billing_enabled');
  assert.ok(teacherBilling, 'Expected email_billing_enabled option for teacher');
  assert.notEqual(
    teacherBilling.description,
    'Nhận email xác nhận học phí và cập nhật xử lý hoàn tiền.',
    'Teacher email_billing_enabled description must not use student tuition/refund copy',
  );
  assert.ok(
    /thu nhập|chi trả/i.test(`${teacherBilling.label} ${teacherBilling.description}`),
    'Teacher email_billing_enabled copy should reference payroll/earnings',
  );

  const studentOptions = notificationPreferenceOptions('student');
  const studentBilling = studentOptions.find((item) => item.key === 'email_billing_enabled');
  assert.ok(studentBilling, 'Expected email_billing_enabled option for student');
  assert.equal(
    studentBilling.description,
    'Nhận email xác nhận học phí và cập nhật xử lý hoàn tiền.',
  );
});

test('BUG-13b: general-comm-v1 criteria and feedback snippet presets are localized in Vietnamese', () => {
  assert.equal(
    typeof localizeRubricCriterionTitle,
    'function',
    'Expected localizeRubricCriterionTitle to be exported from rubric-catalog.ts',
  );

  const generalCriteria: ReadonlyArray<[string, string]> = [
    ['main_idea_comprehension', 'Main Idea & Context Comprehension'],
    ['detail_accuracy', 'Specific Detail Accuracy'],
    ['pragmatic_inference', 'Intent, Tone & Pragmatic Inference'],
    ['discourse_tracking', 'Connected Speech & Turn Tracking'],
    ['communicative_fluency', 'Communicative Fluency & Coherence'],
    ['lexical_appropriacy', 'Lexical Range & Appropriacy'],
    ['grammatical_control', 'Grammatical Range & Control'],
    ['pronunciation_intelligibility', 'Pronunciation & Intelligibility'],
    ['gist_structure', 'Gist & Text Structure Understanding'],
    ['detail_extraction', 'Key Information & Detail Extraction'],
    ['inference_purpose', 'Inference & Writer Purpose'],
    ['contextual_vocabulary', 'Vocabulary in Context'],
    ['task_fulfillment', 'Message Clarity & Task Fulfillment'],
    ['organization_cohesion', 'Organization & Cohesion'],
    ['vocabulary_register', 'Vocabulary & Register Appropriacy'],
    ['grammar_mechanics', 'Grammar Accuracy & Mechanics'],
  ];

  for (const [code, englishTitle] of generalCriteria) {
    const localized = localizeRubricCriterionTitle(code, englishTitle);
    assert.notEqual(
      localized,
      englishTitle,
      `Expected criterion "${code}" to return Vietnamese label instead of "${englishTitle}"`,
    );
    assert.ok(localized.trim().length > 0);
  }

  assert.equal(
    localizeRubricCriterionTitle('task_achievement', 'Task Achievement'),
    'Task Achievement',
    'IELTS criteria should preserve fallbackTitle when not overridden',
  );

  const englishCategories = new Set([
    'Pronunciation',
    'Fluency',
    'Vocabulary',
    'Cohesion',
    'Grammar',
    'Listening / Reading',
  ]);
  for (const snippet of BUILT_IN_FEEDBACK_SNIPPETS) {
    assert.equal(
      englishCategories.has(snippet.category),
      false,
      `Expected Vietnamese category for snippet "${snippet.id}", got "${snippet.category}"`,
    );
    assert.equal(
      /^[A-Za-z0-9\s&/()-]+$/.test(snippet.title),
      false,
      `Expected Vietnamese title for snippet "${snippet.id}", got "${snippet.title}"`,
    );
    assert.ok(snippet.body.trim().length > 10, `Expected non-empty snippet body for ${snippet.id}`);
  }
});

test('BUG-19c: PublicStatus renders role="status" <p> instead of <h1> while loading', () => {
  const loadingHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(PublicStatus, {
        title: 'Đang tải…',
        loading: true,
      }),
    ),
  );

  assert.equal(
    /<h1\b/i.test(loadingHtml),
    false,
    'Loading PublicStatus must not render an <h1> heading',
  );
  assert.ok(
    loadingHtml.includes('role="status"'),
    'Loading PublicStatus must expose role="status"',
  );
  assert.match(
    loadingHtml,
    /<p[^>]*>Đang tải…<\/p>/,
    'Loading PublicStatus should render title inside a <p> element',
  );

  const readyHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(PublicStatus, {
        title: 'Không tìm thấy trang',
      }),
    ),
  );
  assert.match(
    readyHtml,
    /<h1[^>]*>Không tìm thấy trang<\/h1>/,
    'Non-loading PublicStatus should still render <h1>',
  );
});

test('PR-46: rubric criterion localization preserves custom text and non-general-comm rubrics', () => {
  assert.equal(
    localizeRubricCriterionTitle(
      'main_idea_comprehension',
      'Main Idea & Context Comprehension',
      'general-comm-v1',
    ),
    'Hiểu ý chính & ngữ cảnh',
  );
  assert.equal(
    localizeRubricCriterionDescription(
      'main_idea_comprehension',
      'Identifies central topic, situation, and speaker goals in everyday and workplace exchanges.',
      'general-comm-v1',
    ),
    'Nhận diện chủ đề trọng tâm, tình huống và mục đích người nói trong giao tiếp hằng ngày và công việc.',
  );

  // Admin-customized title/description on general-comm-v1 must not be overwritten.
  assert.equal(
    localizeRubricCriterionTitle(
      'main_idea_comprehension',
      'Custom Executive Listening Title',
      'general-comm-v1',
    ),
    'Custom Executive Listening Title',
  );
  assert.equal(
    localizeRubricCriterionDescription(
      'main_idea_comprehension',
      'Custom description edited by admin',
      'general-comm-v1',
    ),
    'Custom description edited by admin',
  );

  // Other rubrics that happen to share criterion_code must keep their own text.
  assert.equal(
    localizeRubricCriterionTitle(
      'main_idea_comprehension',
      'Main Idea & Context Comprehension',
      'corporate-comm-v2',
    ),
    'Main Idea & Context Comprehension',
  );
  assert.equal(
    localizeRubricCriterionDescription(
      'main_idea_comprehension',
      'Identifies central topic, situation, and speaker goals in everyday and workplace exchanges.',
      'corporate-comm-v2',
    ),
    'Identifies central topic, situation, and speaker goals in everyday and workplace exchanges.',
  );
});
