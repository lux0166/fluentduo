import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  buildCustomPracticeBody,
  closedSubmissionNotice,
  formatLinkedGoalSummary,
  formatOmittedCriterionLabel,
  legacyBlockedNotice,
} from '../src/copy';

test('formatLinkedGoalSummary strips trailing periods to avoid double dots', () => {
  assert.equal(
    formatLinkedGoalSummary(['Trình bày đề xuất kèm lý do và ví dụ.']),
    'Đã gắn 1 mục tiêu lộ trình: Trình bày đề xuất kèm lý do và ví dụ.',
  );
  assert.equal(
    formatLinkedGoalSummary(['Viết email đề xuất.', 'Trình bày lý do rõ ràng...']),
    'Đã gắn 2 mục tiêu lộ trình: Viết email đề xuất, Trình bày lý do rõ ràng.',
  );
});

test('TextLink renders a leading left arrow for back links and a trailing right arrow for forward links', async () => {
  const originalMatchMedia = globalThis.matchMedia;
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    writable: true,
    value: () => ({
      matches: false,
      media: '',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
  try {
    const { TextLink } = await import('../src/ui');
    const backHtml = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(TextLink, { to: '/student/lich-hoc', back: true, children: 'Về lịch học' }),
      ),
    );
    assert.ok(backHtml.includes('tabler-icon-arrow-left'), backHtml);
    assert.ok(!backHtml.includes('tabler-icon-arrow-right'), backHtml);
    assert.ok(
      backHtml.indexOf('tabler-icon-arrow-left') < backHtml.indexOf('Về lịch học'),
      `Expected left arrow before text: ${backHtml}`,
    );

    const forwardHtml = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(TextLink, { to: '/student/bai-tap', children: 'Xem bài tập' }),
      ),
    );
    assert.ok(forwardHtml.includes('tabler-icon-arrow-right'), forwardHtml);
    assert.ok(!forwardHtml.includes('tabler-icon-arrow-left'), forwardHtml);
    assert.ok(
      forwardHtml.indexOf('Xem bài tập') < forwardHtml.indexOf('tabler-icon-arrow-right'),
      `Expected right arrow after text: ${forwardHtml}`,
    );
  } finally {
    if (originalMatchMedia === undefined) {
      Reflect.deleteProperty(globalThis, 'matchMedia');
    } else {
      Object.defineProperty(globalThis, 'matchMedia', {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  }
});

test('global header shell-actions CSS lives in styles.css (not lazy notifications.css) and handles admin tablet width + sticky scroll margin', () => {
  const stylesCss = readFileSync(path.resolve('src/styles.css'), 'utf8');
  const notificationsCss = readFileSync(path.resolve('src/notifications.css'), 'utf8');
  assert.ok(stylesCss.includes('.shell-actions'), 'styles.css must style .shell-actions globally');
  assert.ok(
    stylesCss.includes('.notification-link'),
    'styles.css must style .notification-link globally',
  );
  assert.ok(
    !notificationsCss.includes('.shell-actions'),
    'lazy notifications.css must not own global .shell-actions styles',
  );
  assert.ok(
    stylesCss.includes('scroll-margin-top'),
    'styles.css should set scroll-margin-top so sticky header does not cover focused fields',
  );
  assert.ok(
    stylesCss.includes(".nav-dock[data-role='admin'] a"),
    'styles.css should compact admin nav links at tablet widths',
  );
});

test('buildCustomPracticeBody isolates mode-specific context so error_drill params do not leak into skill_practice', () => {
  const shared = {
    enrollmentId: 'enroll-1',
    difficulty: 'core' as const,
    writingTaskType: 'general_writing' as const,
    speakingPartKind: 'part2_cue_card' as const,
    attachedGoalId: 'goal-1',
    sourceErrorId: 'err-1',
    sourceTakeawayId: 'take-1',
    topicHint: '  ',
  };

  const skillBody = buildCustomPracticeBody({
    ...shared,
    skill: 'reading',
    effectiveMode: 'skill_practice',
  });
  assert.equal(skillBody.focus_goal_id, undefined);
  assert.equal(skillBody.source_lesson_error_id, undefined);
  assert.equal(skillBody.source_takeaway_id, undefined);

  const goalBody = buildCustomPracticeBody({
    ...shared,
    skill: 'writing',
    effectiveMode: 'goal_rehearsal',
  });
  assert.equal(goalBody.focus_goal_id, 'goal-1');
  assert.equal(goalBody.source_lesson_error_id, undefined);
  assert.equal(goalBody.source_takeaway_id, undefined);

  const drillBody = buildCustomPracticeBody({
    ...shared,
    skill: 'writing',
    effectiveMode: 'error_drill',
  });
  assert.equal(drillBody.focus_goal_id, undefined);
  assert.equal(drillBody.source_lesson_error_id, 'err-1');
  assert.equal(drillBody.source_takeaway_id, 'take-1');

  const warmupBody = buildCustomPracticeBody({
    ...shared,
    skill: 'speaking',
    effectiveMode: 'diagnostic_warmup',
  });
  assert.equal(warmupBody.focus_goal_id, undefined);
  assert.equal(warmupBody.source_lesson_error_id, undefined);
  assert.equal(warmupBody.source_takeaway_id, undefined);
});

test('closedSubmissionNotice distinguishes submitted work awaiting review from overdue missing submissions', () => {
  assert.equal(closedSubmissionNotice(true, false, true), 'Đã nộp bài · đang chờ giáo viên chấm.');
  assert.equal(closedSubmissionNotice(true, false, false), 'Bài tập đã quá hạn nộp.');
  assert.equal(closedSubmissionNotice(false, false, false), null);
  assert.equal(closedSubmissionNotice(true, true, true), null);
});

test('formatOmittedCriterionLabel never leaks raw snake_case criterion codes', () => {
  assert.equal(
    formatOmittedCriterionLabel('pronunciation_intelligibility'),
    'Phát âm (Pronunciation)',
  );
  assert.equal(formatOmittedCriterionLabel('pronunciation'), 'Phát âm (Pronunciation)');
  assert.ok(!formatOmittedCriterionLabel('pronunciation_intelligibility').includes('_'));
});

test('legacyBlockedNotice only directs admins to lots below when legacy lots exist in the list', () => {
  assert.ok(legacyBlockedNotice('admin', true).includes('bên dưới'));
  assert.ok(!legacyBlockedNotice('admin', false).includes('các lô dữ liệu cũ bên dưới'));
  assert.ok(legacyBlockedNotice('student', false).includes('quản trị viên'));
});
