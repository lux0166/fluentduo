import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  applyLearnerThemeToDocument,
  getLearnerTheme,
  setLearnerTheme,
  subscribeLearnerTheme,
  toggleLearnerTheme,
} from '../src/learner-theme';

afterEach(() => {
  setLearnerTheme('light');
  delete (globalThis as { document?: unknown }).document;
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

test('learner-theme defaults to light, toggles cleanly, and updates document dataset', () => {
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

  assert.equal(getLearnerTheme(), 'light');

  let notifications = 0;
  const unsubscribe = subscribeLearnerTheme(() => {
    notifications += 1;
  });

  const next = toggleLearnerTheme();
  assert.equal(next, 'dark');
  assert.equal(getLearnerTheme(), 'dark');
  assert.equal(store.get('fluentduo:learner-theme'), 'dark');
  assert.equal(dataset.learnerTheme, 'dark');
  assert.equal(notifications, 1);

  applyLearnerThemeToDocument(null);
  assert.equal(dataset.learnerTheme, undefined);

  setLearnerTheme('light');
  assert.equal(getLearnerTheme(), 'light');
  assert.equal(dataset.learnerTheme, 'light');
  assert.equal(notifications, 2);

  unsubscribe();
});
