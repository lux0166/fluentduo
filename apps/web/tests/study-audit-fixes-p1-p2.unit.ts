import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import test from 'node:test';
import {
  buildClozePrompt,
  buildMcqChoices,
  checkClozeAnswer,
  normalizeReviewCard,
  type FsrsReviewCardLike,
} from '../src/learner-fsrs-utils';
import { buildVocabDeckList, filterCardsByDeckSelection } from '../src/lib/dictionary-api';
import { formatCriterionScore, formatScoreWithUnit } from '../src/rubric-catalog';
import { buildContextualPrompts } from '../src/components/shell/learner-coach-engine';
import { summarizePostSubmitLoop } from '../src/exams/exams-utils';

function makeCard(overrides: Partial<FsrsReviewCardLike> & { id: string }): FsrsReviewCardLike {
  return {
    source_type: 'learner_saved',
    skill: 'reading',
    category: 'vocabulary',
    prompt_front: 'sustainable',
    answer_back: 'bền vững, duy trì lâu dài',
    example_sentence: 'Sustainable transport lowers daily travel costs.',
    leitner_box: 1,
    due_at: '2026-12-15T10:00:00.000Z',
    status: 'active',
    is_due: true,
    ...overrides,
  };
}

test('ISSUE-04: learner_saved vocabulary card uses Vietnamese meaning for MCQ and masks prompt_front in example for Cloze', () => {
  const target = makeCard({
    id: 'v1',
    prompt_front: 'sustainable',
    answer_back: 'bền vững, duy trì lâu dài',
    example_sentence: 'Sustainable transport lowers daily travel costs.',
  });
  const pool = [
    target,
    makeCard({
      id: 'v2',
      prompt_front: 'resilient',
      answer_back: 'kiên cường, có khả năng phục hồi nhanh',
      example_sentence: 'Resilient cities recover rapidly after floods.',
    }),
    makeCard({
      id: 'v3',
      prompt_front: 'reliable',
      answer_back: 'đáng tin cậy, ổn định',
      example_sentence: 'Reliable buses save commuters time.',
    }),
    makeCard({
      id: 'v4',
      prompt_front: 'efficient',
      answer_back: 'hiệu quả, tiết kiệm năng lượng',
      example_sentence: 'Efficient trains reduce emissions.',
    }),
  ];

  const norm = normalizeReviewCard(target);
  assert.equal(norm.targetAnswer, 'bền vững, duy trì lâu dài');
  assert.equal(norm.ttsText, 'Sustainable transport lowers daily travel costs.');

  const choices = buildMcqChoices(target, pool);
  assert.ok(choices);
  assert.equal(choices.length, 4);
  const correctChoice = choices.find((c) => c.isCorrect);
  assert.equal(correctChoice?.text, 'bền vững, duy trì lâu dài');
  assert.equal(
    choices.some((c) => c.text.toLowerCase().includes('sustainable')),
    false,
    'MCQ choices for vocabulary card must never leak the prompt word inside English example sentences',
  );

  const cloze = buildClozePrompt(target);
  assert.equal(cloze.prompt, '______ transport lowers daily travel costs.');
  assert.equal(cloze.answer, 'sustainable');
  assert.equal(cloze.hint, 'bền vững, duy trì lâu dài');
  assert.equal(checkClozeAnswer('sustainable', cloze.answer), true);
  assert.equal(checkClozeAnswer('Sustainable', cloze.answer), true);
});

test('ISSUE-06 (Frontend): Learner-facing UI files, coach prompts, and exam summaries contain zero FSRS jargon', () => {
  const prompts = buildContextualPrompts({
    pathname: '/student/on-tap',
    dueReviewCount: 5,
    weakestSkill: 'writing',
  } as never);
  for (const item of prompts) {
    assert.doesNotMatch(item.label, /\bFSRS\b/i, `Coach prompt label leaked FSRS: ${item.label}`);
    assert.doesNotMatch(item.query, /\bFSRS\b/i, `Coach prompt query leaked FSRS: ${item.query}`);
  }

  const postLoop = summarizePostSubmitLoop({
    fsrs_cards_created: 3,
    kg_synced: true,
    pce_synced: false,
    skill_percents: { reading: 80 },
  } as never);
  assert.doesNotMatch(
    postLoop.fsrsLabel,
    /\bFSRS\b/i,
    `Exam summary leaked FSRS: ${postLoop.fsrsLabel}`,
  );

  // Static guard across learner-facing web source (excluding admin/ and teacher-* files and code identifiers/comments)
  const webSrcRoot = resolve(import.meta.dirname, '../src');
  const violations: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        if (entry === 'admin') continue;
        walk(full);
        continue;
      }
      if (!entry.endsWith('.ts') && !entry.endsWith('.tsx')) continue;
      if (entry.startsWith('teacher-') || entry === 'teaching-context.tsx') continue;
      const rel = relative(webSrcRoot, full).replace(/\\/g, '/');
      if (rel === 'pce/pce-data.ts') continue; // contains regex stripping FSRS
      const lines = readFileSync(full, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^\s*(?:import|export|interface|type|const|let|function|class|\/\/|\*)/.test(line)) {
          return;
        }
        if (/\bFSRS(?:-6)?\b/.test(line)) {
          violations.push(`${rel}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
  }
  walk(webSrcRoot);
  assert.deepEqual(violations, [], `Learner-facing UI leaked FSRS:\n${violations.join('\n')}`);
});

test('ISSUE-14: StudentExamsHub defaults to Kho luyện đề (bank) when URL omits ?tab= and assigned_exams is empty', async () => {
  const examsUtils = await import('../src/exams/exams-utils');
  assert.equal(
    typeof (examsUtils as Record<string, unknown>).resolveDefaultExamHubTab,
    'function',
    'Expected resolveDefaultExamHubTab helper in exams-utils.ts',
  );
  const resolveTab = (
    examsUtils as unknown as {
      resolveDefaultExamHubTab: (
        rawParam: string | null,
        counts: { assigned: number; bank: number; ai: number },
      ) => string;
    }
  ).resolveDefaultExamHubTab;

  assert.equal(resolveTab(null, { assigned: 0, bank: 31, ai: 0 }), 'bank');
  assert.equal(resolveTab(null, { assigned: 2, bank: 31, ai: 1 }), 'assigned');
  assert.equal(resolveTab('assigned', { assigned: 0, bank: 31, ai: 0 }), 'assigned');
  assert.equal(resolveTab('history', { assigned: 0, bank: 31, ai: 0 }), 'history');
});

test('ISSUE-15: formatScoreWithUnit and formatCriterionScore never render Band 75/9 when value exceeds band scale_max', () => {
  const ieltsRubric = { scale_max: 9, unit_label: 'band' as const };
  assert.equal(formatScoreWithUnit(6.5, ieltsRubric), 'Band 6,5/9');
  assert.equal(formatScoreWithUnit(75, ieltsRubric), '75%');
  assert.doesNotMatch(formatScoreWithUnit(75, ieltsRubric), /Band\s+75\/9/i);
  assert.doesNotMatch(formatScoreWithUnit(75, ieltsRubric), /\/100/);
  assert.equal(formatCriterionScore(75, ieltsRubric), '75%');
});

test('ISSUE-16: DashboardInProgressCard formats exam titles with formatExamPaperDisplay to strip raw (test) tag', () => {
  const src = readFileSync(
    resolve(import.meta.dirname, '../src/learner-dashboard-analytics.tsx'),
    'utf8',
  );
  assert.match(
    src,
    /formatExamPaperDisplay/,
    'learner-dashboard-analytics.tsx must strip crawler split tags like (test) via formatExamPaperDisplay',
  );
});

test('ISSUE-17: buildVocabDeckList deduplicates auto-deck aliases and avoids double-counting Lỗi nói AI inside Tự luyện AI', () => {
  const cards = [
    { id: 'c1', source_type: 'lesson_error', deck_name: 'Buổi học 1–1' },
    { id: 'c2', source_type: 'lesson_takeaway', deck_name: 'Buổi học 1-1' },
    { id: 'c3', source_type: 'ai_practice_error', deck_name: 'Tự luyện AI' },
    { id: 'c4', source_type: 'ai_practice_error', deck_name: null },
    { id: 'c5', source_type: 'ai_practice_error', deck_name: 'Lỗi nói AI' },
    { id: 'c6', source_type: 'ai_practice_error', deck_name: 'Lỗi nói AI' },
    { id: 'c7', source_type: 'learner_saved', deck_name: 'IELTS Reading' },
  ];

  const list = buildVocabDeckList(cards, ['Buổi học 1–1', 'Tự luyện AI', 'IELTS Reading']);
  const lessonButtons = list.filter((d) => /buổi học 1/i.test(d.label));
  const aiButtons = list.filter((d) => /^tự luyện ai$/i.test(d.label));
  const speakErrButtons = list.filter((d) => /^lỗi nói ai$/i.test(d.label));

  assert.equal(lessonButtons.length, 1, 'Must render only one Buổi học 1–1 button');
  assert.equal(lessonButtons[0]?.count, 2);
  assert.equal(aiButtons.length, 1, 'Must render only one Tự luyện AI button');
  assert.equal(
    aiButtons[0]?.count,
    2,
    'Tự luyện AI count must not double-count cards already placed in Lỗi nói AI',
  );
  assert.equal(speakErrButtons.length, 1);
  assert.equal(speakErrButtons[0]?.count, 2);

  assert.deepEqual(
    filterCardsByDeckSelection(cards, { kind: 'auto', key: 'ai_errors' }).map((c) => c.id),
    ['c3', 'c4'],
  );
  assert.deepEqual(
    filterCardsByDeckSelection(cards, { kind: 'custom', name: 'Lỗi nói AI' }).map((c) => c.id),
    ['c5', 'c6'],
  );
});

test('ISSUE-03 UI & ISSUE-09 UI & ISSUE-12 UI: hide raw error_code, auto-scroll conversation chat, and hide raw fallback gloss noise', () => {
  const speakingSrc = readFileSync(
    resolve(import.meta.dirname, '../src/practice-speaking.tsx'),
    'utf8',
  );
  const writingSrc = readFileSync(
    resolve(import.meta.dirname, '../src/practice-writing.tsx'),
    'utf8',
  );
  const aiPracticeSrc = readFileSync(
    resolve(import.meta.dirname, '../src/ai-practice.tsx'),
    'utf8',
  );
  assert.doesNotMatch(
    speakingSrc,
    /viewedAttempt\.error_code \? ` \(\$\{viewedAttempt\.error_code\}\)`/,
  );
  assert.doesNotMatch(
    writingSrc,
    /viewedAttempt\.error_code \? ` \(\$\{viewedAttempt\.error_code\}\)`/,
  );
  assert.doesNotMatch(
    aiPracticeSrc,
    /activeSession\.error_code \? ` \(\$\{activeSession\.error_code\}\)`/,
  );

  const convSrc = readFileSync(
    resolve(import.meta.dirname, '../src/practice-conversation.tsx'),
    'utf8',
  );
  assert.match(
    convSrc,
    /scrollTop\s*=\s*.*scrollHeight|scrollIntoView/,
    'Conversation chat must auto-scroll to newest turn',
  );

  const readingSrc = readFileSync(
    resolve(import.meta.dirname, '../src/practice-reading.tsx'),
    'utf8',
  );
  assert.match(
    readingSrc,
    /entry\.source\s*!==\s*'fallback'|source\s*===\s*'fallback'/,
    'Reading bilingual support box must filter out raw fallback placeholder copy',
  );
});
