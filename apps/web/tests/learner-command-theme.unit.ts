import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  getLearnerTheme,
  getLearnerThemePreference,
  resolveLearnerTheme,
  setLearnerTheme,
  toggleLearnerTheme,
} from '../src/learner-theme';
import {
  buildCommandAttentionItems,
  shouldIgnoreGlobalShortcut,
} from '../src/components/shell/learner-command-utils';

afterEach(() => {
  setLearnerTheme('light');
  delete (globalThis as { document?: unknown }).document;
  delete (globalThis as { localStorage?: unknown }).localStorage;
  delete (globalThis as { window?: unknown }).window;
});

test('resolveLearnerTheme resolves light, dark, and system preferences correctly', () => {
  assert.equal(resolveLearnerTheme('light', true), 'light');
  assert.equal(resolveLearnerTheme('dark', false), 'dark');
  assert.equal(resolveLearnerTheme('system', true), 'dark');
  assert.equal(resolveLearnerTheme('system', false), 'light');
});

test('learner-theme stores system preference and resolves via matchMedia', () => {
  const store = new Map<string, string>();
  const dataset: Record<string, string> = {};
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
  (globalThis as { document?: unknown }).document = {
    documentElement: { dataset },
  };
  (globalThis as { window?: unknown }).window = {
    matchMedia: () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  };

  setLearnerTheme('system');
  assert.equal(getLearnerThemePreference(), 'system');
  assert.equal(store.get('fluentduo:learner-theme'), 'system');
  assert.equal(getLearnerTheme(), 'dark');
  assert.equal(dataset.learnerTheme, 'dark');

  const toggled = toggleLearnerTheme();
  assert.equal(toggled, 'light');
  assert.equal(getLearnerThemePreference(), 'light');
});

test('shouldIgnoreGlobalShortcut ignores editable targets and allows regular UI controls', () => {
  assert.equal(shouldIgnoreGlobalShortcut(null), false);
  assert.equal(
    shouldIgnoreGlobalShortcut({
      tagName: 'INPUT',
      isContentEditable: false,
    } as unknown as EventTarget),
    true,
  );
  assert.equal(
    shouldIgnoreGlobalShortcut({
      tagName: 'TEXTAREA',
      isContentEditable: false,
    } as unknown as EventTarget),
    true,
  );
  assert.equal(
    shouldIgnoreGlobalShortcut({
      tagName: 'SELECT',
      isContentEditable: false,
    } as unknown as EventTarget),
    true,
  );
  assert.equal(
    shouldIgnoreGlobalShortcut({
      tagName: 'DIV',
      isContentEditable: true,
    } as unknown as EventTarget),
    true,
  );
  assert.equal(
    shouldIgnoreGlobalShortcut({
      tagName: 'BUTTON',
      isContentEditable: false,
    } as unknown as EventTarget),
    false,
  );
  assert.equal(
    shouldIgnoreGlobalShortcut({
      tagName: 'BODY',
      isContentEditable: false,
    } as unknown as EventTarget),
    false,
  );
});

test('buildCommandAttentionItems prioritizes overdue tasks, FSRS due cards, and upcoming lesson up to 3 items', () => {
  const full = buildCommandAttentionItems({
    enrollmentId: 'enr-1',
    overdueTasks: 2,
    pendingTasks: 4,
    dueReviewCount: 7,
    nextLessonAt: '2026-12-01T19:00:00+07:00',
    nextLessonId: 'les-99',
  });
  assert.equal(full.length, 3);
  assert.equal(full[0]?.kind, 'overdue_assignment');
  assert.equal(full[0]?.tone, 'danger');
  assert.ok(full[0]?.to.includes('/student/bai-tap'));
  assert.equal(full[1]?.kind, 'due_fsrs');
  assert.ok(full[1]?.to.includes('/student/on-tap'));
  assert.ok(full[1]?.to.includes('enr-1'));
  assert.equal(full[2]?.kind, 'upcoming_lesson');
  assert.equal(full[2]?.to, '/student/lich-hoc/les-99');

  const empty = buildCommandAttentionItems({
    enrollmentId: 'enr-1',
    overdueTasks: 0,
    pendingTasks: 0,
    dueReviewCount: 0,
    nextLessonAt: null,
    nextLessonId: null,
  });
  assert.deepEqual(empty, []);
});
