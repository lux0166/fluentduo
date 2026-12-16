import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  PHRASE_CATEGORIES,
  PHRASE_STUDIO_STEPS,
  buildPhraseReviewCardPayload,
  computePhraseModuleCompletionPercent,
  evaluateLearnerPhraseSentence,
  evaluatePhraseExerciseAnswer,
  filterAndSortPhraseModules,
  getPhraseCategoryMeta,
  mergeCompletedPhraseSteps,
} from '../src/lib/phrase-studio-utils';
import {
  VIDEO_CEFR_FILTERS,
  VIDEO_DRILL_MODES,
  VIDEO_PLAYBACK_SPEEDS,
  buildYouTubeInteractiveEmbedUrl,
  buildYouTubeThumbnailUrl,
  computeVideoModeProgressBars,
  evaluateShadowingSimilarity,
  evaluateVideoQuizAnswers,
  extractYouTubeVideoId,
  filterAndSortVideoDrills,
  findActiveSegmentIndex,
  formatSegmentTimestamp,
  resolveVideoEmbedUrl,
} from '../src/lib/video-shadowing-utils';
import {
  collectAvailableExamTaskTypes,
  computeExamSkillKpis,
  filterExamPapers,
  formatLearnerSyncCardsLabel,
  inferExamPaperTaskTypes,
  isExamPracticeLookupEnabled,
  resolveExamDifficultyTier,
  resolveExamDifficultyTierLabel,
  type ExamAttempt,
  type ExamPaperSummary,
} from '../src/exams/exams-utils';

test('P3-2 regression: sentence-drill-studio.tsx uses Vietnamese placeholders with zero English leaks or FSRS jargon', () => {
  const srcRoot = resolve(import.meta.dirname, '../src');
  const drillSrc = readFileSync(resolve(srcRoot, 'sentence-drill-studio.tsx'), 'utf8');
  assert.ok(
    drillSrc.includes('placeholder="Nhập câu tiếng Anh bạn nghe được..."'),
    'Dictation textarea must use exact Vietnamese placeholder',
  );
  assert.equal(drillSrc.includes('Type the English sentence here...'), false);
  assert.equal(drillSrc.includes('Write your English translation...'), false);
  assert.equal(/\bFSRS\b/i.test(drillSrc), false);
});

test('phrase-studio-utils defines 4 categories with Vietnamese contrast pairs and 4 ordered steps', () => {
  assert.deepEqual(
    PHRASE_CATEGORIES.map((c) => c.id),
    ['collocations', 'phrasal_verbs', 'verb_patterns', 'sentence_starters'],
  );
  assert.equal(
    getPhraseCategoryMeta('collocations').contrastPair.wrongExample,
    'I did a lot of mistakes.',
  );
  assert.equal(
    getPhraseCategoryMeta('collocations').contrastPair.rightExample,
    'I made a lot of mistakes.',
  );
  assert.equal(
    getPhraseCategoryMeta('phrasal_verbs').contrastPair.rightExample,
    'We put off the meeting.',
  );
  assert.equal(
    getPhraseCategoryMeta('verb_patterns').contrastPair.rightExample,
    'I avoid eating late.',
  );
  assert.ok(
    getPhraseCategoryMeta('sentence_starters').contrastPair.rightExample.includes(
      'From my perspective',
    ),
  );

  assert.deepEqual(
    PHRASE_STUDIO_STEPS.map((s) => s.label),
    ['1. Học cụm', '2. Lật thẻ', '3. Luyện tập', '4. Tự đặt câu'],
  );
});

test('filterAndSortPhraseModules filters by group and places teacher-assigned modules first', () => {
  const modules = [
    { module_key: 'col-1', group: 'collocations' as const, assigned_by_teacher_id: null },
    { module_key: 'pv-1', group: 'phrasal_verbs' as const, assigned_by_teacher_id: 't-1' },
    { module_key: 'col-2', group: 'collocations' as const, assigned_by_teacher_id: 't-1' },
    { module_key: 'col-3', group: 'collocations' as const, assigned_by_teacher_id: null },
  ];

  const sorted = filterAndSortPhraseModules(modules, 'collocations');
  assert.deepEqual(
    sorted.map((m) => m.module_key),
    ['col-2', 'col-1', 'col-3'],
  );
});

test('phrase exercise checker and learner sentence validator handle fill, choice, and inflected phrases', () => {
  const choiceRes = evaluatePhraseExerciseAnswer(
    {
      kind: 'choice',
      correctAnswer: 'make',
      acceptedAnswers: ['make'],
    },
    'Make',
  );
  assert.equal(choiceRes.isCorrect, true);

  const wrongChoice = evaluatePhraseExerciseAnswer(
    {
      kind: 'choice',
      correctAnswer: 'make',
    },
    'do',
  );
  assert.equal(wrongChoice.isCorrect, false);

  const fillRes = evaluatePhraseExerciseAnswer(
    {
      kind: 'fill',
      correctAnswer: 'put off',
      acceptedAnswers: ['put off', 'postponed'],
    },
    'Put off.',
  );
  assert.equal(fillRes.isCorrect, true);

  const goodInflected = evaluateLearnerPhraseSentence(
    'I made a mistake during the presentation yesterday.',
    'make a mistake',
  );
  assert.equal(goodInflected.isValid, true);
  assert.equal(goodInflected.usesTargetPhrase, true);

  const goodPhrasal = evaluateLearnerPhraseSentence(
    'We are putting off the product launch until Friday.',
    'put off',
  );
  assert.equal(goodPhrasal.isValid, true);
  assert.equal(goodPhrasal.usesTargetPhrase, true);

  const missingTarget = evaluateLearnerPhraseSentence(
    'I went to the market early this morning.',
    'make a mistake',
  );
  assert.equal(missingTarget.isValid, false);
  assert.equal(missingTarget.usesTargetPhrase, false);

  const tooShort = evaluateLearnerPhraseSentence('make a mistake', 'make a mistake');
  assert.equal(tooShort.isValid, false);
});

test('computePhraseModuleCompletionPercent, mergeCompletedPhraseSteps, and buildPhraseReviewCardPayload produce bounded valid output', () => {
  assert.equal(computePhraseModuleCompletionPercent([]), 0);
  assert.equal(computePhraseModuleCompletionPercent([1, 2, 4]), 75);
  assert.equal(computePhraseModuleCompletionPercent([1, 2, 3, 4]), 100);
  assert.deepEqual(mergeCompletedPhraseSteps([3, 1], 2), [1, 2, 3]);
  assert.deepEqual(mergeCompletedPhraseSteps([1, 2], 2), [1, 2]);

  const card = buildPhraseReviewCardPayload({
    enrollmentId: '11111111-1111-4111-8111-111111111111',
    phrase: 'make a decision',
    meaningVi: 'đưa ra quyết định',
    exampleEn: 'We need to make a decision before noon.',
    exampleVi: 'Chúng ta cần đưa ra quyết định trước buổi trưa.',
    moduleTitle: 'Collocations với Make & Do',
    category: 'collocations',
  });
  assert.equal(card.enrollment_id, '11111111-1111-4111-8111-111111111111');
  assert.equal(card.prompt_front, 'make a decision');
  assert.ok(card.answer_back.includes('đưa ra quyết định'));
  assert.ok(card.deck_name && card.deck_name.length <= 80);
});

test('video-shadowing-utils filters by CEFR, sorts teacher-assigned first, and builds 4 mode progress bars', () => {
  assert.deepEqual(
    VIDEO_CEFR_FILTERS.map((f) => f.id),
    ['all', 'A2', 'B1', 'B2', 'C1'],
  );
  assert.deepEqual([...VIDEO_PLAYBACK_SPEEDS], [0.75, 1, 1.15]);
  assert.deepEqual(
    VIDEO_DRILL_MODES.map((m) => [m.id, m.label]),
    [
      ['dictation', 'Chép chính tả'],
      ['shadowing', 'Shadowing'],
      ['sentence_builder', 'Xếp câu'],
      ['comprehension', 'Trắc nghiệm'],
    ],
  );

  const clips = [
    { video_key: 'v1', cefr_level: 'B1' as const, is_teacher_assigned: false },
    { video_key: 'v2', cefr_level: 'B2' as const, is_teacher_assigned: true },
    { video_key: 'v3', cefr_level: 'B1' as const, is_teacher_assigned: true },
    { video_key: 'v4', cefr_level: 'A2' as const, is_teacher_assigned: false },
  ];

  assert.deepEqual(
    filterAndSortVideoDrills(clips, 'all').map((c) => c.video_key),
    ['v2', 'v3', 'v1', 'v4'],
  );
  assert.deepEqual(
    filterAndSortVideoDrills(clips, 'B1').map((c) => c.video_key),
    ['v3', 'v1'],
  );

  const bars = computeVideoModeProgressBars(
    {
      dictation: {
        completed_segments: 3,
        total_segments: 6,
        best_score_pct: 90,
        attempts_count: 2,
      },
      shadowing: {
        completed_segments: 2,
        total_segments: 6,
        best_score_pct: 82,
        attempts_count: 1,
      },
      sentence_builder: {
        completed_segments: 0,
        total_segments: 6,
        best_score_pct: null,
        attempts_count: 0,
      },
      comprehension: {
        completed_segments: 0,
        total_segments: 3,
        best_score_pct: null,
        attempts_count: 0,
      },
    },
    6,
    3,
  );

  assert.deepEqual(
    bars.map((b) => ({ mode: b.mode, valueLabel: b.valueLabel, percent: b.percent })),
    [
      { mode: 'dictation', valueLabel: '3/6', percent: 50 },
      { mode: 'shadowing', valueLabel: '2/6', percent: 33 },
      { mode: 'sentence_builder', valueLabel: '0/6', percent: 0 },
      { mode: 'comprehension', valueLabel: 'Chưa làm', percent: 0 },
    ],
  );
});

test('video-shadowing-utils synced transcript, shadowing similarity, quiz grading, and safe embed URL parsing', () => {
  const segments = [
    { index: 0, start_sec: 0, end_sec: 4.5, text: 'Welcome back to our weekly meeting.' },
    { index: 1, start_sec: 4.5, end_sec: 9.2, text: 'Let us review the timeline carefully.' },
    { index: 2, start_sec: 9.2, end_sec: 14.0, text: 'We can share the draft before Friday.' },
  ];
  assert.equal(findActiveSegmentIndex(segments, 0), 0);
  assert.equal(findActiveSegmentIndex(segments, 5.1), 1);
  assert.equal(findActiveSegmentIndex(segments, 13.9), 2);
  assert.equal(findActiveSegmentIndex(segments, 20), 2);
  assert.equal(findActiveSegmentIndex([], 3), -1);

  assert.equal(formatSegmentTimestamp(0), '00:00');
  assert.equal(formatSegmentTimestamp(65.4), '01:05');

  const highSim = evaluateShadowingSimilarity(
    "We don't have enough time for the full demo.",
    'we do not have enough time for the full demo',
  );
  assert.equal(highSim.similarityPercent, 100);
  assert.equal(highSim.isPassed, true);

  const partialSim = evaluateShadowingSimilarity(
    'We need to finalize the presentation slides before noon.',
    'We need finalize slides',
  );
  assert.ok(partialSim.similarityPercent > 0 && partialSim.similarityPercent < 70);
  assert.equal(partialSim.isPassed, false);
  assert.ok(partialSim.missingWords.length >= 3);

  const quiz = evaluateVideoQuizAnswers(
    [
      { id: 'q1', correct_index: 0 },
      { id: 'q2', correct_index: 2 },
    ],
    { q1: 0, q2: 1 },
  );
  assert.equal(quiz.correctCount, 1);
  assert.equal(quiz.totalCount, 2);
  assert.equal(quiz.scorePercent, 50);
  assert.equal(quiz.resultsByQuestionId.q1, true);
  assert.equal(quiz.resultsByQuestionId.q2, false);

  assert.deepEqual(resolveVideoEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), {
    kind: 'youtube',
    src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0',
  });
  assert.deepEqual(resolveVideoEmbedUrl('https://youtu.be/dQw4w9WgXcQ'), {
    kind: 'youtube',
    src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0',
  });
  assert.deepEqual(resolveVideoEmbedUrl('https://cdn.example.com/clip.mp4'), {
    kind: 'video',
    src: 'https://cdn.example.com/clip.mp4',
  });
  assert.equal(resolveVideoEmbedUrl('javascript:alert(1)'), null);
  assert.equal(resolveVideoEmbedUrl(''), null);

  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=xvjK-4NXRsM'), 'xvjK-4NXRsM');
  assert.equal(extractYouTubeVideoId('https://youtu.be/K93fMnFKwfI'), 'K93fMnFKwfI');
  assert.equal(extractYouTubeVideoId('javascript:alert(1)'), null);
  assert.equal(
    buildYouTubeThumbnailUrl('https://www.youtube.com/watch?v=xvjK-4NXRsM'),
    'https://i.ytimg.com/vi/xvjK-4NXRsM/hqdefault.jpg',
  );
  assert.equal(buildYouTubeThumbnailUrl('https://cdn.example.com/clip.mp4'), null);
  const interactiveEmbed = buildYouTubeInteractiveEmbedUrl(
    'https://www.youtube.com/watch?v=xvjK-4NXRsM',
    'https://www.fluentduo.tech',
  );
  assert.ok(interactiveEmbed?.startsWith('https://www.youtube-nocookie.com/embed/xvjK-4NXRsM?'));
  assert.ok(interactiveEmbed?.includes('enablejsapi=1'));
  assert.ok(interactiveEmbed?.includes('cc_load_policy=1'));
  assert.ok(interactiveEmbed?.includes('origin=https%3A%2F%2Fwww.fluentduo.tech'));
});

test('exams-utils Sprint 5: 3-tier difficulty, task-type chips, per-skill KPIs, and practice-only lookup guard', () => {
  assert.equal(resolveExamDifficultyTier('A1'), 'beginner');
  assert.equal(resolveExamDifficultyTier('A2'), 'beginner');
  assert.equal(resolveExamDifficultyTier('B1'), 'intermediate');
  assert.equal(resolveExamDifficultyTier('B2'), 'intermediate');
  assert.equal(resolveExamDifficultyTier('C1'), 'advanced');
  assert.equal(resolveExamDifficultyTier('C2'), 'advanced');
  assert.equal(resolveExamDifficultyTierLabel('beginner'), 'Làm quen');
  assert.equal(resolveExamDifficultyTierLabel('intermediate'), 'Trung cấp');
  assert.equal(resolveExamDifficultyTierLabel('advanced'), 'Nâng cao');

  assert.equal(isExamPracticeLookupEnabled('practice'), true);
  assert.equal(isExamPracticeLookupEnabled('exam'), false);
  assert.equal(isExamPracticeLookupEnabled('mock'), false);
  assert.equal(isExamPracticeLookupEnabled('adaptive'), false);
  assert.equal(isExamPracticeLookupEnabled('retry_wrong'), false);
  assert.equal(isExamPracticeLookupEnabled(undefined), false);
  assert.equal(formatLearnerSyncCardsLabel(0), 'Không phát sinh thẻ lỗi mới');
  assert.equal(formatLearnerSyncCardsLabel(3), '+3 thẻ ôn tập mới');
  assert.equal(/\bFSRS\b/i.test(formatLearnerSyncCardsLabel(3)), false);

  const papers: Array<
    Pick<
      ExamPaperSummary,
      'id' | 'title' | 'summary' | 'exam_track' | 'cefr_level' | 'focus_skills'
    >
  > = [
    {
      id: 'p1',
      title: 'IELTS Writing Task 1: Bar Chart & Process',
      summary: 'Academic writing task 1 chart description.',
      exam_track: 'ielts',
      cefr_level: 'B2',
      focus_skills: ['writing'],
    },
    {
      id: 'p2',
      title: 'IELTS Writing Task 2: Technology Opinion Essay',
      summary: 'Argumentative essay writing task 2.',
      exam_track: 'ielts',
      cefr_level: 'C1',
      focus_skills: ['writing'],
    },
    {
      id: 'p3',
      title: 'IELTS Speaking Part 2 Cue Card & Part 3 Discussion',
      summary: 'Speaking part 2 and part 3 fluency check.',
      exam_track: 'ielts',
      cefr_level: 'B1',
      focus_skills: ['speaking'],
    },
    {
      id: 'p4',
      title: 'TOEIC Reading Part 5–7 Practice',
      summary: 'Vocabulary and grammar plus reading passage comprehension.',
      exam_track: 'toeic',
      cefr_level: 'A2',
      focus_skills: ['reading'],
    },
  ];

  const [p1, p2, p3, p4] = papers;
  assert.ok(p1 && p2 && p3 && p4);
  assert.ok(inferExamPaperTaskTypes(p1).includes('task_1'));
  assert.ok(inferExamPaperTaskTypes(p2).includes('task_2'));
  assert.ok(inferExamPaperTaskTypes(p3).includes('part_2'));
  assert.ok(inferExamPaperTaskTypes(p3).includes('part_3'));
  assert.ok(inferExamPaperTaskTypes(p4).includes('part_5_7'));

  const writingChips = collectAvailableExamTaskTypes(papers, 'writing');
  assert.deepEqual(
    writingChips.map((c) => ({ id: c.id, count: c.count })),
    [
      { id: 'task_1', count: 1 },
      { id: 'task_2', count: 1 },
    ],
  );

  const advancedTask2 = filterExamPapers({
    papers,
    trackFilter: 'ielts',
    skillFilter: 'writing',
    difficultyTier: 'advanced',
    taskType: 'task_2',
  });
  assert.deepEqual(
    advancedTask2.map((p) => p.id),
    ['p2'],
  );

  const attempts: Array<
    Pick<
      ExamAttempt,
      | 'id'
      | 'paper_id'
      | 'status'
      | 'started_at'
      | 'percent_score'
      | 'post_submit_summary'
      | 'adaptive_summary'
    >
  > = [
    {
      id: 'a1',
      paper_id: 'p1',
      status: 'graded',
      started_at: '2026-12-10T08:00:00.000Z',
      percent_score: 72,
      post_submit_summary: {
        skill_percents: { writing: 72 },
        weak_topics: [],
        weak_criteria: [],
        fsrs_cards_created: 0,
        kg_synced: true,
        pce_synced: true,
        completed_at: '2026-12-10T08:30:00.000Z',
      },
      adaptive_summary: null,
    },
    {
      id: 'a2',
      paper_id: 'p2',
      status: 'graded',
      started_at: '2026-12-14T08:00:00.000Z',
      percent_score: 84,
      post_submit_summary: {
        skill_percents: { writing: 84 },
        weak_topics: [],
        weak_criteria: [],
        fsrs_cards_created: 0,
        kg_synced: true,
        pce_synced: true,
        completed_at: '2026-12-14T08:30:00.000Z',
      },
      adaptive_summary: null,
    },
    {
      id: 'a3',
      paper_id: 'p1',
      status: 'in_progress',
      started_at: '2026-12-15T08:00:00.000Z',
      percent_score: 99,
      post_submit_summary: null,
      adaptive_summary: null,
    },
  ];

  const writingKpis = computeExamSkillKpis(papers, attempts, 'writing');
  assert.deepEqual(writingKpis, {
    availableCount: 2,
    completedCount: 2,
    latestPercent: 84,
    bestPercent: 84,
  });

  const listeningKpis = computeExamSkillKpis(papers, attempts, 'listening');
  assert.deepEqual(listeningKpis, {
    availableCount: 0,
    completedCount: 0,
    latestPercent: null,
    bestPercent: null,
  });
});

test('Sprint 5 source guards: zero FSRS jargon, practice-only exam lookup, profile cadence options, and studio mounts', () => {
  const srcRoot = resolve(import.meta.dirname, '../src');
  const checkedFiles = [
    'sentence-drill-studio.tsx',
    'phrase-studio.tsx',
    'video-shadowing-studio.tsx',
    'exams/student-exams-hub.tsx',
    'exams/exam-runner.tsx',
    'student-profile.tsx',
  ];

  for (const rel of checkedFiles) {
    const src = readFileSync(resolve(srcRoot, rel), 'utf8');
    assert.equal(/\bFSRS\b/i.test(src), false, `${rel} must not contain raw FSRS jargon`);
  }

  const studiosSrc = readFileSync(resolve(srcRoot, 'student-practice-studios.tsx'), 'utf8');
  assert.ok(studiosSrc.includes('./phrase-studio'));
  assert.ok(studiosSrc.includes('./video-shadowing-studio'));
  assert.ok(studiosSrc.includes('./sentence-drill-studio'));
  assert.ok(studiosSrc.includes('./practice-conversation'));
  assert.equal(/\bFSRS\b/i.test(studiosSrc), false);

  const studentSrc = readFileSync(resolve(srcRoot, 'student.tsx'), 'utf8');
  assert.ok(studentSrc.includes('path="luyen-cau"'));
  assert.ok(studentSrc.includes('path="cum-tu"'));
  assert.ok(studentSrc.includes('path="video"'));
  assert.ok(studentSrc.includes('path="luyen-noi"'));

  const examRunnerSrc = readFileSync(resolve(srcRoot, 'exams/exam-runner.tsx'), 'utf8');
  assert.ok(examRunnerSrc.includes('isExamPracticeLookupEnabled(attempt.attempt_mode)'));
  assert.ok(examRunnerSrc.includes('SelectionTranslateWrapper'));
  assert.ok(examRunnerSrc.includes('ClickableTextWithLookup'));
  assert.equal(examRunnerSrc.includes('syncLoop.fsrsLabel'), false);
  assert.ok(examRunnerSrc.includes('formatLearnerSyncCardsLabel'));

  const profileSrc = readFileSync(resolve(srcRoot, 'student-profile.tsx'), 'utf8');
  assert.ok(profileSrc.includes('15, 30, 45, 60, 90, 120'));
  assert.ok(profileSrc.includes('Giao tiếp hằng ngày'));
  assert.ok(profileSrc.includes('Luyện thi IELTS/TOEIC'));
  assert.ok(profileSrc.includes('Gửi tối đa 1 email lúc 19h nếu trong ngày bạn chưa học.'));
});
