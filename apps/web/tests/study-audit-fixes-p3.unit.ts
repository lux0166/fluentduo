import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildPhraseReviewCardPayload } from '../src/lib/phrase-studio-utils';
import * as rubricCatalog from '../src/rubric-catalog';

const webSrc = (rel: string) => readFileSync(resolve(import.meta.dirname, '../src', rel), 'utf8');

test('ISSUE-18: Video studio TTS clips and browser-only listening display honest audio labels', () => {
  const videoSrc = webSrc('video-shadowing-studio.tsx');
  assert.match(
    videoSrc,
    /Audio mẫu kèm phụ đề đồng bộ/,
    'TTS-backed clips must show honest audio label',
  );

  const listeningSrc = webSrc('practice-listening.tsx');
  assert.match(
    listeningSrc,
    /Giọng đọc trình duyệt/,
    'Browser-only listening mode must clearly label browser TTS playback',
  );
});

test('ISSUE-19: Localization removes (Fallback) & rubric jargon, localizes IELTS criteria & compound POS labels', async () => {
  const speakingSrc = webSrc('practice-speaking.tsx');
  const writingSrc = webSrc('practice-writing.tsx');

  assert.doesNotMatch(speakingSrc, /Nhập văn bản \(Fallback\)/);
  assert.match(speakingSrc, /Nhập văn bản \(khi không dùng micro\)/);
  assert.doesNotMatch(speakingSrc, /tiêu chí rubric/i);
  assert.doesNotMatch(writingSrc, /tiêu chí rubric/i);

  assert.equal(
    typeof (rubricCatalog as Record<string, unknown>).formatCriterionDisplayTitle,
    'function',
    'Expected formatCriterionDisplayTitle helper in rubric-catalog.ts',
  );
  const fmtCriterion = (
    rubricCatalog as unknown as {
      formatCriterionDisplayTitle: (code: string, fallback: string) => string;
    }
  ).formatCriterionDisplayTitle;

  assert.equal(
    fmtCriterion('fluency_coherence', 'Fluency and Coherence'),
    'Độ trôi chảy & Mạch lạc',
  );
  assert.equal(fmtCriterion('lexical_resource', 'Lexical Resource'), 'Vốn từ vựng');
  assert.equal(
    fmtCriterion('grammatical_range_accuracy', 'Grammatical Range and Accuracy'),
    'Ngữ pháp & Độ chính xác',
  );
  assert.equal(fmtCriterion('pronunciation', 'Pronunciation'), 'Phát âm');

  const dictApi = await import('../src/lib/dictionary-api');
  assert.equal(
    typeof (dictApi as Record<string, unknown>).formatDictionaryPosLabel,
    'function',
    'Expected formatDictionaryPosLabel helper in dictionary-api.ts',
  );
  const fmtPos = (dictApi as unknown as { formatDictionaryPosLabel: (pos: string) => string })
    .formatDictionaryPosLabel;

  assert.equal(fmtPos('modal verb'), 'Động từ khuyết thiếu');
  assert.equal(fmtPos('adjective, noun'), 'Tính từ, Danh từ');
  assert.equal(fmtPos('verb / noun'), 'Động từ, Danh từ');
});

test('ISSUE-20: All 6 UI polish fixes (no stray paren space, sticky popover CTA, short phrase deck name, empty deck CTA, sticky left panel, clickable radio)', () => {
  // 20.1 Stray space inside "( Ngữ pháp)"
  const convSrc = webSrc('practice-conversation.tsx');
  assert.doesNotMatch(convSrc, /Sửa tự nhiên hơn \(\{' '\}/);

  // 20.2 Sticky bottom footer in WordLookupCard / WordLookupPopover
  const popoverSrc = webSrc('components/word-lookup-popover.tsx');
  assert.match(popoverSrc, /sticky\s+bottom-0/);

  // 20.3 Short auto-deck name for Phrase Studio
  const phraseCard = buildPhraseReviewCardPayload({
    enrollmentId: 'enr-1',
    phrase: 'make a decision',
    meaningVi: 'đưa ra quyết định',
    exampleEn: 'We need to make a decision soon.',
    exampleVi: 'Chúng ta cần sớm đưa ra quyết định.',
    moduleTitle: 'Phân biệt Make & Do trong giao tiếp hằng ngày',
    category: 'collocations',
  });
  assert.ok(
    phraseCard.deck_name.length <= 34,
    `Expected concise deck_name <= 34 chars, got "${phraseCard.deck_name}" (${phraseCard.deck_name.length})`,
  );

  // 20.4 Empty custom deck quick CTA back to Tất cả bộ thẻ
  const deckSrc = webSrc('practice-review-deck.tsx');
  assert.match(deckSrc, /empty-deck-back-all-btn/);

  // 20.5 Sticky left column on Listening & Speaking
  const listeningSrc = webSrc('practice-listening.tsx');
  const speakingSrc = webSrc('practice-speaking.tsx');
  assert.match(listeningSrc, /learner-canvas-span-5[^"]*lg:sticky/);
  assert.match(speakingSrc, /learner-canvas-span-5[^"]*lg:sticky/);

  // 20.6 Radio input in Reading MCQ is visible and not clipped to 1px x 1px
  const practiceCss = webSrc('ai-practice.css');
  assert.doesNotMatch(
    practiceCss,
    /\.practice-option-label\s+input\[type='radio'\]\s*\{[^}]*clip:\s*rect\(0,\s*0,\s*0,\s*0\)/,
    'Reading MCQ radio input must not be clipped to 1px x 1px behind option label',
  );
});

test('POST-FIX-21: live AI conversation and dictionary calls pass AI_REQUEST_TIMEOUT_MS instead of 10s default', () => {
  const convSrc = webSrc('practice-conversation.tsx');
  const dictSrc = webSrc('lib/dictionary-api.ts');
  assert.ok(
    (convSrc.match(/timeoutMs:\s*AI_REQUEST_TIMEOUT_MS/g) ?? []).length >= 4,
    'Expected start, turn, finish, and turn audio calls in practice-conversation.tsx to pass AI_REQUEST_TIMEOUT_MS',
  );
  assert.ok(
    (dictSrc.match(/timeoutMs:\s*AI_REQUEST_TIMEOUT_MS/g) ?? []).length >= 2,
    'Expected single-word AI lookup and selection translation in dictionary-api.ts to pass AI_REQUEST_TIMEOUT_MS',
  );
});
