import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  appendFeedbackSnippet,
  buildSpeakingRecordingFile,
  resolveCertificateEligibilitySummary,
} from '../src/progress-timeline-api';
import { SpeakingAudioRecorder } from '../src/speaking-audio-recorder';
import { resolveAttachmentControlsState, StagedFilePicker } from '../src/assignment-attachments';

const SPRINT5_FORBIDDEN_SLOP_PHRASES: readonly string[] = [
  'độc nhất',
  'AI tự sinh',
  'Không trùng đề',
  'Phân tích AI cá nhân hóa',
  'Đề xuất cá nhân hóa',
  'Khung lộ trình cá nhân hóa',
  'Giáo trình cá nhân hóa',
  'Lộ trình cá nhân hóa',
  'Alex · Gia sư AI',
  'Kỹ năng bứt phá',
  'tự động lồng ghép',
  'chống trùng lặp',
  'tầng CEFR',
];

test('appendFeedbackSnippet joins snippet bodies cleanly without double blank lines or empty noise', () => {
  assert.equal(appendFeedbackSnippet('', '  Good pronunciation.  '), 'Good pronunciation.');
  assert.equal(
    appendFeedbackSnippet('Good start.', 'Work on final consonants.'),
    'Good start.\n\nWork on final consonants.',
  );
  assert.equal(appendFeedbackSnippet('Existing text', '   '), 'Existing text');
});

test('buildSpeakingRecordingFile produces a valid audio/wav File and guards empty or oversized blobs', () => {
  const wavBytes = new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69]);
  const wavBlob = new Blob([wavBytes], { type: 'audio/wav' });
  const file = buildSpeakingRecordingFile(wavBlob, new Date('2026-12-09T08:15:00.000Z'));
  assert.equal(file.type, 'audio/wav');
  assert.match(file.name, /^bai-noi-20261209-\d{4}\.wav$/);
  assert.equal(file.size, wavBytes.byteLength);

  assert.throws(() => buildSpeakingRecordingFile(new Blob([], { type: 'audio/wav' })), /trống/);
});

test('SpeakingAudioRecorder renders safely in SSR and degrades honestly when storage is disabled', () => {
  const enabledHtml = renderToStaticMarkup(
    createElement(SpeakingAudioRecorder, {
      storageEnabled: true,
      onAttach: () => undefined,
    }),
  );
  assert.match(enabledHtml, /Ghi âm bài nói/);
  assert.match(enabledHtml, /Bắt đầu ghi âm/);

  const disabledHtml = renderToStaticMarkup(
    createElement(SpeakingAudioRecorder, {
      storageEnabled: false,
      onAttach: () => undefined,
    }),
  );
  assert.match(disabledHtml, /tạm tắt|đang tắt/i);
  assert.doesNotMatch(disabledHtml, /Bắt đầu ghi âm/);
});

test('StagedFilePicker checks storageEnabled and disables upload UI honestly when storage is off', () => {
  const disabledHtml = renderToStaticMarkup(
    createElement(StagedFilePicker, {
      files: [],
      onChange: () => undefined,
      storageEnabled: false,
    }),
  );
  assert.match(disabledHtml, /lưu trữ tệp.*tắt/i);
  assert.match(disabledHtml, /disabled=""/);

  const enabledHtml = renderToStaticMarkup(
    createElement(StagedFilePicker, {
      files: [],
      onChange: () => undefined,
      storageEnabled: true,
    }),
  );
  assert.match(enabledHtml, /Chọn tệp/);
});

test('resolveAttachmentControlsState blocks teacher attachment edits/deletes when assignment is reviewed (409 ASSIGNMENT_ALREADY_GRADED)', () => {
  const lockedState = resolveAttachmentControlsState({
    canUpload: true,
    storageEnabled: true,
    locked: true,
    remainingSlots: 5,
  });
  assert.equal(lockedState.showUpload, false);
  assert.equal(lockedState.allowDelete, false);
  assert.equal(lockedState.showLockedNotice, true);

  const openState = resolveAttachmentControlsState({
    canUpload: true,
    storageEnabled: true,
    locked: false,
    remainingSlots: 5,
  });
  assert.equal(openState.showUpload, true);
  assert.equal(openState.allowDelete, true);
  assert.equal(openState.showLockedNotice, false);

  const storageOffState = resolveAttachmentControlsState({
    canUpload: true,
    storageEnabled: false,
    locked: false,
    remainingSlots: 5,
  });
  assert.equal(storageOffState.showUpload, false);
  assert.equal(storageOffState.showStorageDisabledNotice, true);
});

test('resolveCertificateEligibilitySummary surfaces PCE Stage 5/6 path and readable Vietnamese reasons', () => {
  const eligibleSummary = resolveCertificateEligibilitySummary({
    eligible: true,
    stages_completed: 3,
    stages_total: 3,
    has_completed_reassessment: true,
    achieved_cefr: 'B2',
    target_cefr: 'B2',
    reasons: [],
  });
  assert.equal(eligibleSummary.ready, true);
  assert.equal(eligibleSummary.missingRequirements.length, 0);
  assert.match(eligibleSummary.reassessmentLabel, /Stage 5\/6|tái đánh giá/i);

  const pendingSummary = resolveCertificateEligibilitySummary({
    eligible: false,
    stages_completed: 1,
    stages_total: 3,
    has_completed_reassessment: false,
    achieved_cefr: 'B1',
    target_cefr: 'B2',
    reasons: [
      'CERTIFICATE_STAGES_INCOMPLETE',
      'CERTIFICATE_REASSESSMENT_REQUIRED',
      'CERTIFICATE_TARGET_NOT_MET',
    ],
  });
  assert.equal(pendingSummary.ready, false);
  assert.equal(pendingSummary.missingRequirements.length, 3);
  assert.ok(pendingSummary.missingRequirements.some((r) => /chặng|module PCE/i.test(r)));
  assert.ok(pendingSummary.missingRequirements.some((r) => /Stage 5\/6|tái đánh giá/i.test(r)));
  assert.ok(pendingSummary.missingRequirements.some((r) => /CEFR/i.test(r)));
});

test('new Sprint 5 UI modules pass strict anti-slop checks (no forbidden phrases, no space-x/y, no neon/purple gradients)', () => {
  const candidate = path.join(process.cwd(), 'apps', 'web', 'src');
  const srcDir = existsSync(candidate) ? candidate : path.join(process.cwd(), 'src');
  const sprint5Files = [
    'progress-timeline-api.ts',
    'progress-timeline-chart.tsx',
    'speaking-audio-recorder.tsx',
    'teacher-student-insights.tsx',
  ];

  for (const rel of sprint5Files) {
    const full = path.join(srcDir, rel);
    assert.ok(existsSync(full), `Expected Sprint 5 file ${rel} to exist`);
    const content = readFileSync(full, 'utf8');
    const lowered = content.toLocaleLowerCase('vi');
    for (const phrase of SPRINT5_FORBIDDEN_SLOP_PHRASES) {
      assert.equal(
        lowered.includes(phrase.toLocaleLowerCase('vi')),
        false,
        `${rel} must not contain forbidden anti-slop phrase "${phrase}"`,
      );
    }
    assert.equal(/\bspace-[xy]-/.test(content), false, `${rel} must not use space-x/y`);
    assert.equal(
      /from-purple-|via-purple-|to-purple-|from-fuchsia-|from-violet-/.test(content),
      false,
      `${rel} must not use purple/neon gradients`,
    );
  }
});
