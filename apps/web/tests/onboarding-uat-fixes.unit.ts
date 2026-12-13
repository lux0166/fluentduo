import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  createListeningAutoSaveQueue,
  formatOnboardingAccountLabel,
  resolvePortraitAssessmentViewState,
  resolveQuickCheckStatusPill,
  resolveStudentGateDestination,
} from '../src/first-conversation-data';

test('UAT-12: gateway phase never displays misleading unsaved-work error pill when exam generation fails before any exam exists', () => {
  const pillAfterGenError = resolveQuickCheckStatusPill({
    phase: 'gateway',
    hasSession: false,
    busy: false,
    generatingAi: false,
    saveState: 'error',
    dirty: false,
  });
  assert.notEqual(pillAfterGenError.state, 'error');
  assert.equal(pillAfterGenError.text.includes('Chưa lưu được'), false);
  assert.equal(pillAfterGenError.text.includes('Bài làm của bạn vẫn còn ở đây'), false);
  assert.equal(pillAfterGenError.state, 'idle');
  assert.equal(pillAfterGenError.text, 'Sẵn sàng');

  const pillWhileGenerating = resolveQuickCheckStatusPill({
    phase: 'gateway',
    hasSession: false,
    busy: true,
    generatingAi: true,
    saveState: 'idle',
    dirty: false,
  });
  assert.equal(pillWhileGenerating.state, 'saving');
  assert.equal(pillWhileGenerating.text.includes('Đang lưu'), false);
});

test('UAT-03: save pill only shows "Đã lưu tiến độ" when !dirty && saveState === "saved"', () => {
  const freshListening = resolveQuickCheckStatusPill({
    phase: 'listening',
    hasSession: true,
    busy: false,
    generatingAi: false,
    saveState: 'idle',
    dirty: false,
  });
  assert.notEqual(freshListening.text, 'Đã lưu tiến độ');
  assert.equal(freshListening.state, 'idle');

  const dirtyAfterPriorSave = resolveQuickCheckStatusPill({
    phase: 'listening',
    hasSession: true,
    busy: false,
    generatingAi: false,
    saveState: 'saved',
    dirty: true,
  });
  assert.notEqual(dirtyAfterPriorSave.text, 'Đã lưu tiến độ');
  assert.notEqual(dirtyAfterPriorSave.state, 'saved');

  const cleanSaved = resolveQuickCheckStatusPill({
    phase: 'listening',
    hasSession: true,
    busy: false,
    generatingAi: false,
    saveState: 'saved',
    dirty: false,
  });
  assert.equal(cleanSaved.state, 'saved');
  assert.equal(cleanSaved.text, 'Đã lưu tiến độ');
});

test('UAT-03: createListeningAutoSaveQueue debounces edits, serializes versions, merges 409 conflicts, and tracks dirty accurately', async () => {
  const savedCalls: Array<{ version: number; answers: Record<string, string | undefined> }> = [];
  const stateHistory: Array<{ state: string; dirty: boolean }> = [];
  let failConflictOnce = false;
  const gate: { release: (() => void) | null } = { release: null };
  let holdFirstSave = true;

  const queue = createListeningAutoSaveQueue({
    initialVersion: 1,
    debounceMs: 25,
    save: async (version, answers) => {
      savedCalls.push({ version, answers: { ...answers } });
      if (holdFirstSave) {
        holdFirstSave = false;
        await new Promise<void>((resolve) => {
          gate.release = resolve;
        });
      }
      if (failConflictOnce) {
        failConflictOnce = false;
        const err = new Error('VERSION_CONFLICT') as Error & { code: string; status: number };
        err.code = 'VERSION_CONFLICT';
        err.status = 409;
        throw err;
      }
    },
    refetchOnConflict: async () => ({
      version: 5,
      answers: { purpose: 'a', category: 'b' },
    }),
    onStateChange: (state, dirty) => {
      stateHistory.push({ state, dirty });
    },
  });

  // Rapid edits coalesce into a single debounced PATCH
  queue.enqueue({ purpose: 'a' });
  assert.equal(queue.isDirty(), true);
  queue.enqueue({ purpose: 'a', category: 'c' });

  // Wait for first debounced save to start
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(savedCalls.length, 1);
  assert.equal(savedCalls[0]?.version, 1);
  assert.deepEqual(savedCalls[0]?.answers, { purpose: 'a', category: 'c' });

  // Edit arrives while save #1 is in flight -> dirty MUST stay true until save #2 finishes
  queue.enqueue({ purpose: 'a', category: 'c', time: 'b' });
  gate.release?.();
  await queue.flushNow();

  assert.equal(savedCalls.length, 2);
  assert.equal(savedCalls[1]?.version, 2);
  assert.deepEqual(savedCalls[1]?.answers, { purpose: 'a', category: 'c', time: 'b' });
  assert.equal(queue.getVersion(), 3);
  assert.equal(queue.isDirty(), false);
  assert.deepEqual(stateHistory.at(-1), { state: 'saved', dirty: false });

  // 409 VERSION_CONFLICT merges server answers with local answers (local wins) and retries
  failConflictOnce = true;
  queue.enqueue({ purpose: 'a', category: 'c', time: 'b', preparation: 'a' });
  await queue.flushNow();
  assert.equal(queue.getVersion(), 6);
  assert.equal(queue.isDirty(), false);
  assert.deepEqual(savedCalls.at(-1), {
    version: 5,
    answers: { purpose: 'a', category: 'c', time: 'b', preparation: 'a' },
  });
});

test('UAT-04: onboarding routes pass account info and logout handler and render Đăng xuất in header', () => {
  assert.equal(formatOnboardingAccountLabel('Nguyễn Văn An', 'an@example.com'), 'Nguyễn Văn An');
  assert.equal(formatOnboardingAccountLabel('   ', 'an@example.com'), 'an@example.com');
  assert.equal(formatOnboardingAccountLabel(undefined, undefined), '');

  const srcRoot = path.resolve(import.meta.dirname, '..', 'src');
  const appTsx = readFileSync(path.join(srcRoot, 'app.tsx'), 'utf8');
  const fcTsx = readFileSync(path.join(srcRoot, 'first-conversation.tsx'), 'utf8');
  const qcTsx = readFileSync(path.join(srcRoot, 'quick-check.tsx'), 'utf8');

  assert.match(appTsx, /<QuickCheckPage[\s\S]*onLogout=\{logout\}/);
  assert.match(appTsx, /<FirstConversationPage[\s\S]*onLogout=\{logout\}/);
  assert.match(fcTsx, /Đăng xuất/);
  assert.match(qcTsx, /Đăng xuất/);
  assert.match(qcTsx, /createListeningAutoSaveQueue/);
});

test('UAT-06: portrait step with satisfied assessment renders completed state and continue CTA instead of mode selector', () => {
  assert.equal(
    resolvePortraitAssessmentViewState({
      assessment_enabled: true,
      assessment_revision: 1,
      assessment_mode: 'quick',
      assessment_satisfied: true,
    }),
    'completed',
  );
  assert.equal(
    resolvePortraitAssessmentViewState({
      assessment_enabled: true,
      assessment_revision: 0,
      assessment_mode: 'full',
      assessment_satisfied: false,
    }),
    'select_mode',
  );
  assert.equal(
    resolvePortraitAssessmentViewState({
      assessment_enabled: false,
      assessment_revision: 0,
      assessment_mode: 'full',
      assessment_satisfied: false,
    }),
    'disabled',
  );
  assert.equal(
    resolveStudentGateDestination({
      step: 'portrait',
      assessment_enabled: true,
      assessment_revision: 1,
      assessment_mode: 'quick',
      assessment_satisfied: true,
    }),
    '/student/bat-dau',
  );

  const srcRoot = path.resolve(import.meta.dirname, '..', 'src');
  const fcTsx = readFileSync(path.join(srcRoot, 'first-conversation.tsx'), 'utf8');
  assert.match(fcTsx, /resolvePortraitAssessmentViewState/);
  assert.match(fcTsx, /Xem lộ trình & nhận học thử/);
  assert.match(fcTsx, /Xem kết quả/);
});

test('UAT-09: first-conversation replaces raw English Quick labels with clean Vietnamese', () => {
  const srcRoot = path.resolve(import.meta.dirname, '..', 'src');
  const fcTsx = readFileSync(path.join(srcRoot, 'first-conversation.tsx'), 'utf8');
  assert.match(fcTsx, /Kiểm tra nhanh/);
  assert.match(fcTsx, /Bắt đầu kiểm tra nhanh/);
  assert.doesNotMatch(fcTsx, />Quick</);
  assert.doesNotMatch(fcTsx, /Bắt đầu Quick/);
});
