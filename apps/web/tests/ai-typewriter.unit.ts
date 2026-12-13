import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildDeepResultAiSummary,
  buildLiveAiEvaluationText,
  buildProposalAiSummary,
  buildQuickResultFallbackSummary,
  splitTypewriterChunks,
} from '../src/components/ai-typewriter-utils';
import { isAssessmentTimeoutError } from '../src/assessment/deep-assessment-state';
import { AiTypewriterText } from '../src/components/ai-typewriter-text';
import { errorMessage } from '../src/copy';

test('splitTypewriterChunks preserves Vietnamese Unicode diacritics, arrows, and exact whitespace', () => {
  const input = 'Trình độ A2 → B1 (67%): cần luyện Hỏi – đáp và Ngữ pháp.';
  const chunks = splitTypewriterChunks(input, 2);

  assert.ok(chunks.length >= 4);
  assert.equal(chunks[chunks.length - 1], input);
  for (let i = 1; i < chunks.length; i++) {
    const prev = chunks[i - 1] ?? '';
    const curr = chunks[i] ?? '';
    assert.ok(curr.length > prev.length, 'chunks must grow monotonically');
    assert.ok(curr.startsWith(prev), 'each chunk must be a prefix of the next');
  }
  assert.deepEqual(splitTypewriterChunks(''), []);
  assert.deepEqual(splitTypewriterChunks('   '), []);
});

test('buildDeepResultAiSummary summarizes band, Listening/Reading counts, priority gaps, and unmeasured skills honestly', () => {
  const withoutSpeaking = buildDeepResultAiSummary({
    indicativeBand: 'A2',
    totalCorrect: 16,
    totalQuestions: 40,
    listeningCorrect: 9,
    listeningTotal: 20,
    readingCorrect: 7,
    readingTotal: 20,
    strengthLabels: ['Mô tả tranh'],
    gapLabels: ['Ngữ pháp', 'Hội thoại'],
    hasSpeakingScore: false,
  });

  assert.equal(withoutSpeaking.includes('Chào bạn, mình là'), false);
  assert.equal(withoutSpeaking.includes('Alex'), false);
  assert.ok(withoutSpeaking.includes('A2'));
  assert.ok(withoutSpeaking.includes('16/40'));
  assert.ok(withoutSpeaking.includes('Nghe 9/20'));
  assert.ok(withoutSpeaking.includes('Đọc 7/20'));
  assert.ok(withoutSpeaking.includes('Ngữ pháp'));
  assert.ok(withoutSpeaking.includes('Nói và Viết'));

  const withSpeaking = buildDeepResultAiSummary({
    indicativeBand: 'B1',
    totalCorrect: 24,
    totalQuestions: 40,
    listeningCorrect: 13,
    listeningTotal: 20,
    readingCorrect: 11,
    readingTotal: 20,
    strengthLabels: ['Đọc hiểu'],
    gapLabels: ['Hỏi – đáp'],
    hasSpeakingScore: true,
  });

  assert.ok(withSpeaking.includes('B1'));
  assert.ok(withSpeaking.includes('kỹ năng Viết'));
  assert.equal(withSpeaking.includes('Nói và Viết'), false);
});

test('buildProposalAiSummary summarizes CEFR target, cadence, priority focus, and estimated skills', () => {
  const summary = buildProposalAiSummary({
    entryCefr: 'A2',
    targetCefr: 'B1',
    totalWeeks: 12,
    sessionsPerWeek: 3,
    strengths: ['Mô tả tranh 67%'],
    priorityGapLabels: ['Ngữ pháp', 'Hội thoại'],
    estimatedSkillLabels: ['Nói', 'Viết'],
  });

  assert.equal(summary.includes('Chào bạn, mình là'), false);
  assert.equal(summary.includes('Alex'), false);
  assert.equal(summary.includes('lộ trình cá nhân'), false);
  assert.ok(summary.includes('A2 → B1'));
  assert.ok(summary.includes('12 tuần'));
  assert.ok(summary.includes('Ngữ pháp'));
  assert.ok(summary.includes('Nói, Viết'));
});

test('AiTypewriterText renders full text synchronously in SSR without caret or duplicate sr-only/sizer copies', () => {
  const sample = 'Phân tích AI hoàn tất cho lộ trình A2 → B1.';
  const html = renderToStaticMarkup(
    createElement(AiTypewriterText, {
      text: sample,
      storageKey: 'test-ssr-key',
    }),
  );

  assert.equal(
    html.split(sample).length - 1,
    1,
    `Completed AiTypewriterText must render text exactly once in DOM, got: ${html}`,
  );
  assert.equal(html.includes('sr-only'), false);
  assert.equal(html.includes('fd-typewriter-sizer'), false);
  assert.equal(html.includes('aria-hidden="true"'), false);
  assert.equal(html.includes('fd-typewriter-caret'), false);
  assert.equal(html.includes('Hiện toàn bộ'), false);
});

test('error copy for LESSON_VOCAB_LIMIT_REACHED and INVALID_TIMEZONE avoids Active Recall and IANA jargon', () => {
  const vocabErr = errorMessage(Object.assign(new Error(), { code: 'LESSON_VOCAB_LIMIT_REACHED' }));
  const tzErr = errorMessage(Object.assign(new Error(), { code: 'INVALID_TIMEZONE' }));
  assert.equal(vocabErr.includes('Active Recall'), false, vocabErr);
  assert.ok(vocabErr.includes('Sổ ôn tập'), vocabErr);
  assert.equal(tzErr.includes('IANA'), false, tzErr);
});

test('buildLiveAiEvaluationText composes real ai_live commentary without duplication and returns null for deterministic fallback', () => {
  const liveText = buildLiveAiEvaluationText(
    {
      headline: 'Nghe công sở A2 → B1',
      assessment_commentary:
        'Bạn trả lời đúng 2/4 câu Nghe nhanh và nắm ý chính tốt. Kỹ năng Nói, Đọc, Viết sẽ được giáo viên xác nhận ở buổi học thử 1–1.',
      goals: ['Nghe họp ngắn'],
      barriers: ['Nghe bắt chi tiết'],
      recommended_focus: 'Ưu tiên Nghe hội thoại công sở ở chặng 1.',
      provenance: 'ai_live',
    },
    {
      title: 'Tiếng Anh Công Sở A2 → B1',
      summary: '3 chặng nâng Nghe và phản xạ họp nhóm lên B1.',
    },
  );
  assert.ok(liveText);
  assert.ok(liveText.includes('2/4 câu Nghe nhanh'));
  assert.ok(liveText.includes('Ưu tiên Nghe hội thoại công sở ở chặng 1.'));
  assert.ok(liveText.includes('3 chặng nâng Nghe và phản xạ họp nhóm lên B1.'));

  const punctuatedJoin = buildLiveAiEvaluationText(
    {
      headline: 'Công sở A1 → A2',
      assessment_commentary: 'Bạn đúng 2/4 câu Nghe nhanh.',
      recommended_focus: 'Nghe bắt chi tiết và ý chính',
      provenance: 'ai_live',
    },
    {
      summary: 'Nâng tiếng Anh công việc trong 8 tuần.',
    },
  );
  assert.equal(
    punctuatedJoin,
    'Bạn đúng 2/4 câu Nghe nhanh. Nghe bắt chi tiết và ý chính. Nâng tiếng Anh công việc trong 8 tuần.',
  );

  const fallbackText = buildLiveAiEvaluationText(
    {
      headline: 'Tiếng Anh 1-1',
      goals: ['Giao tiếp'],
      barriers: ['Nghe nhanh'],
      recommended_focus: 'Luyện nghe',
      provenance: 'deterministic_fallback',
    },
    null,
  );
  assert.equal(fallbackText, null);
});

test('buildQuickResultFallbackSummary summarizes X/4 Listening honestly without /100, and isAssessmentTimeoutError identifies timeout/abort errors', () => {
  const text = buildQuickResultFallbackSummary({
    correct: 2,
    total: 4,
    mainIdea: 1,
    details: 1,
    hasSpeakingScore: false,
  });
  assert.ok(text.includes('2/4'));
  assert.equal(text.includes('/100'), false);
  assert.ok(text.includes('buổi học thử 1–1'));

  assert.equal(isAssessmentTimeoutError(new DOMException('Aborted', 'AbortError')), true);
  assert.equal(isAssessmentTimeoutError(new DOMException('Timed out', 'TimeoutError')), true);
  assert.equal(isAssessmentTimeoutError({ code: 'AI_TIMEOUT', status: 504 }), true);
  assert.equal(isAssessmentTimeoutError({ code: 'VALIDATION_FAILED', status: 422 }), false);
});
