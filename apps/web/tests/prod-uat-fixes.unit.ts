import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { reconcileScratchpadLoad, type ScratchpadState } from '../src/classroom-scratchpad';
import { normalizeTeacherCertifications } from '../src/teacher-certifications';
import { isLessonInProgress, LessonStatusBadge } from '../src/status-badges';
import { beginRealtimeLogout, finishRealtimeLogout, resumeRealtimeStream } from '../src/realtime';

test('reconcileScratchpadLoad preserves saved version 1 against stale cached load data (version 0)', () => {
  const savedLocal: ScratchpadState = {
    shared_notes: 'Practice past simple sentences',
    vocab_items: [{ term: 'elaborate', meaning: 'giải thích rõ' }],
    version: 1,
    dirty: false,
  };
  const staleInitialLoad = {
    lesson_id: 'lesson-1',
    shared_notes: '',
    vocab_items: [],
    version: 0,
    updated_by: null,
    updated_at: null,
  };

  // Same lesson, not forced reload -> MUST NOT revert to stale version 0
  const afterSave = reconcileScratchpadLoad(savedLocal, staleInitialLoad, {
    lessonChanged: false,
    forceReload: false,
  });
  assert.equal(afterSave.adopted, false);
  assert.equal(afterSave.conflict, null);
  assert.equal(afterSave.state.version, 1);
  assert.equal(afterSave.state.shared_notes, 'Practice past simple sentences');
  assert.equal(afterSave.state.vocab_items.length, 1);

  // Explicit "Tải lại" (forceReload) adopts freshly fetched server payload even if dirty
  const dirtyLocal: ScratchpadState = {
    ...savedLocal,
    shared_notes: 'Unsaved local draft',
    dirty: true,
  };
  const freshReloadPayload = {
    lesson_id: 'lesson-1',
    shared_notes: 'Server authoritative note',
    vocab_items: [{ term: 'concise', meaning: 'ngắn gọn' }],
    version: 2,
    updated_by: 'teacher-1',
    updated_at: '2026-12-10T01:00:00.000Z',
  };
  const forced = reconcileScratchpadLoad(dirtyLocal, freshReloadPayload, {
    lessonChanged: false,
    forceReload: true,
  });
  assert.equal(forced.adopted, true);
  assert.equal(forced.conflict, null);
  assert.equal(forced.state.version, 2);
  assert.equal(forced.state.dirty, false);
  assert.equal(forced.state.shared_notes, 'Server authoritative note');

  // Background reload after 409 VERSION_CONFLICT while dirty surfaces remoteConflict banner
  const conflicted = reconcileScratchpadLoad(dirtyLocal, freshReloadPayload, {
    lessonChanged: false,
    forceReload: false,
  });
  assert.equal(conflicted.adopted, false);
  assert.equal(conflicted.conflict?.version, 2);
  assert.equal(conflicted.state.shared_notes, 'Unsaved local draft');
  assert.equal(conflicted.state.dirty, true);

  // Switching to a different lesson adopts the new lesson's scratchpad even at version 0
  const switched = reconcileScratchpadLoad(savedLocal, staleInitialLoad, {
    lessonChanged: true,
    forceReload: false,
  });
  assert.equal(switched.adopted, true);
  assert.equal(switched.state.version, 0);
  assert.equal(switched.state.shared_notes, '');
});

test('normalizeTeacherCertifications handles string items, structured objects, and strips empty titles', () => {
  assert.deepEqual(
    normalizeTeacherCertifications([
      'TESOL',
      '  IELTS 8.0 ',
      { title: 'CELTA', issuer: 'Cambridge', year: 2022 },
      { title: '   ', issuer: 'Blank' },
      '',
      null,
    ]),
    [
      { title: 'TESOL', issuer: null, year: null },
      { title: 'IELTS 8.0', issuer: null, year: null },
      { title: 'CELTA', issuer: 'Cambridge', year: 2022 },
    ],
  );
  assert.deepEqual(normalizeTeacherCertifications(undefined), []);
});

test('isLessonInProgress and LessonStatusBadge render "Đang diễn ra" during live scheduled lesson window', () => {
  const start = '2026-12-10T02:00:00.000Z';
  const end = '2026-12-10T03:00:00.000Z';
  const lesson = { status: 'scheduled' as const, starts_at: start, ends_at: end };

  assert.equal(isLessonInProgress(lesson, Date.parse('2026-12-10T01:59:59.000Z')), false);
  assert.equal(isLessonInProgress(lesson, Date.parse('2026-12-10T02:00:00.000Z')), true);
  assert.equal(isLessonInProgress(lesson, Date.parse('2026-12-10T02:30:00.000Z')), true);
  assert.equal(isLessonInProgress(lesson, Date.parse('2026-12-10T03:00:00.000Z')), false);
  assert.equal(
    isLessonInProgress({ ...lesson, status: 'completed' }, Date.parse('2026-12-10T02:30:00.000Z')),
    false,
  );

  const liveHtml = renderToStaticMarkup(
    createElement(LessonStatusBadge, { status: 'scheduled', inProgress: true }),
  );
  assert.match(liveHtml, /Đang diễn ra/);
  assert.doesNotMatch(liveHtml, /Đã đặt/);

  const upcomingHtml = renderToStaticMarkup(
    createElement(LessonStatusBadge, { status: 'scheduled', inProgress: false }),
  );
  assert.match(upcomingHtml, /Đã đặt/);
});

test('landing finale heading has no stray space before period', () => {
  const srcPath = path.join(import.meta.dirname, '..', 'src', 'landing.tsx');
  const source = readFileSync(srcPath, 'utf8');
  assert.doesNotMatch(source, /chính bạn<span>\.<\/span>/);
  assert.match(source, /<span>chính bạn\.<\/span>/);
});

test('realtime logout lifecycle helpers settle safely without throwing in SSR/node environment', async () => {
  beginRealtimeLogout();
  await finishRealtimeLogout(0);
  resumeRealtimeStream();
  assert.ok(true);
});
