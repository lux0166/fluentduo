import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AI_REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from '../src/api';
import {
  buildHighlightedErrorSegments,
  clampExamDurationInput,
  classifyExamAttachmentKind,
  computeAttemptProgress,
  computeCatProgressSummary,
  computeRubricCriterionPercent,
  extractTeacherKgWeakTopics,
  formatCountdownSeconds,
  getRemainingSeconds,
  resolveExamTrackLabel,
  resolveGlobalPaperAttachments,
  resolveQuestionAttachments,
  resolveQuestionStatus,
  serializeTeacherStudioQuestions,
  summarizePostSubmitLoop,
  validateTeacherExamForm,
  type ExamAttachment,
} from '../src/exams/exams-utils';

test('formatCountdownSeconds and getRemainingSeconds handle positive, critical, and expired timers', () => {
  assert.equal(formatCountdownSeconds(1205), '20:05');
  assert.equal(formatCountdownSeconds(59), '00:59');
  assert.equal(formatCountdownSeconds(-10), '00:00');

  const future = new Date('2026-12-02T10:15:00.000Z').toISOString();
  const past = new Date('2026-12-02T09:59:50.000Z').toISOString();
  const nowMs = new Date('2026-12-02T10:00:00.000Z').getTime();

  assert.equal(getRemainingSeconds(future, nowMs), 900);
  assert.equal(getRemainingSeconds(past, nowMs), 0);
  assert.equal(getRemainingSeconds(null, nowMs), null);
});

test('computeAttemptProgress and resolveQuestionStatus reflect answered, flagged, and graded states', () => {
  const qIds = ['q1', 'q2', 'q3'];
  const answers = { q1: 'A', q2: '   ' };
  assert.deepEqual(computeAttemptProgress(qIds, answers), {
    answeredCount: 1,
    totalCount: 3,
    percent: 33,
  });

  assert.equal(
    resolveQuestionStatus({
      questionId: 'q1',
      answers: { q1: 'A' },
      flagged: new Set(['q2']),
      details: {
        q1: {
          awarded_points: 1,
          max_points: 1,
          is_correct: true,
          needs_manual: false,
          comment: null,
        },
      },
    }),
    'correct',
  );
  assert.equal(
    resolveQuestionStatus({
      questionId: 'q2',
      answers: {},
      flagged: new Set(['q2']),
      details: {},
    }),
    'flagged',
  );
  assert.equal(
    resolveQuestionStatus({
      questionId: 'q3',
      answers: { q3: 'text' },
      flagged: new Set(),
      details: {},
    }),
    'answered',
  );
  assert.equal(
    resolveQuestionStatus({
      questionId: 'q3',
      answers: {},
      flagged: new Set(),
      details: {},
    }),
    'unanswered',
  );
});

test('validateTeacherExamForm enforces title, questions, and MCQ keys cleanly', () => {
  assert.equal(
    validateTeacherExamForm({
      title: ' ',
      durationMinutes: 15,
      questions: [],
    }),
    'Vui lòng nhập tiêu đề đề kiểm tra.',
  );

  assert.equal(
    validateTeacherExamForm({
      title: 'Kiểm tra giữa kỳ B1',
      durationMinutes: 20,
      questions: [
        {
          skill: 'reading',
          question_type: 'mcq',
          passage: '',
          prompt: 'Pick one option',
          options: [
            { key: 'A', text: 'One' },
            { key: 'B', text: '' },
          ],
          correct_answer: 'A',
          explanation: '',
          points: 1,
        },
      ],
    }),
    'Câu 1 cần đủ nội dung các phương án trắc nghiệm.',
  );

  assert.equal(
    validateTeacherExamForm({
      title: 'Kiểm tra giữa kỳ B1',
      durationMinutes: 20,
      questions: [
        {
          skill: 'writing',
          question_type: 'essay',
          passage: '',
          prompt: 'Viết 80 từ về kế hoạch học tập.',
          options: [],
          correct_answer: '',
          explanation: '',
          points: 5,
        },
      ],
    }),
    null,
  );
});

test('resolveExamTrackLabel formats Vietnamese track labels cleanly', () => {
  assert.equal(resolveExamTrackLabel('ielts'), 'IELTS');
  assert.equal(resolveExamTrackLabel('toeic'), 'TOEIC');
  assert.equal(resolveExamTrackLabel('cefr'), 'Chuẩn CEFR');
  assert.equal(resolveExamTrackLabel('general'), 'Giao tiếp tổng hợp');
});

test('AI_REQUEST_TIMEOUT_MS gives live LLM exam generation and grading ample time above REQUEST_TIMEOUT_MS', () => {
  assert.ok(AI_REQUEST_TIMEOUT_MS >= 60_000);
  assert.ok(AI_REQUEST_TIMEOUT_MS > REQUEST_TIMEOUT_MS);
});

test('classifyExamAttachmentKind categorizes audio, images, PDFs, and generic files cleanly', () => {
  assert.equal(classifyExamAttachmentKind('audio/mpeg; charset=binary'), 'audio');
  assert.equal(classifyExamAttachmentKind('audio/wav'), 'audio');
  assert.equal(classifyExamAttachmentKind('image/png'), 'image');
  assert.equal(classifyExamAttachmentKind('application/pdf'), 'pdf');
  assert.equal(
    classifyExamAttachmentKind(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ),
    'file',
  );
});

test('resolveQuestionAttachments binds shared audio_attachment_id per question and hides it from global panel', () => {
  const mkAtt = (
    id: string,
    questionId: string | null,
    mimeType: string,
    fileName: string,
  ): ExamAttachment => ({
    id,
    paper_id: 'p1',
    question_id: questionId,
    file_name: fileName,
    mime_type: mimeType,
    size_bytes: 1024,
    sha256: 'a'.repeat(64),
    uploaded_by: null,
    created_at: '2026-12-04T00:00:00.000Z',
    content_url: `/api/v1/exams/attachments/${id}/content`,
    download_url: `/api/v1/exams/attachments/${id}/content?download=1`,
    can_delete: false,
  });

  const sharedAudio1 = mkAtt('att-a1', null, 'audio/wav', 'p3-g01.wav');
  const sharedAudio2 = mkAtt('att-a2', null, 'audio/wav', 'p3-g02.wav');
  const q1Photo = mkAtt('att-img1', 'q1', 'image/jpeg', 'p1-01.jpg');
  const globalPdf = mkAtt('att-pdf', null, 'application/pdf', 'reference.pdf');
  const all = [sharedAudio1, sharedAudio2, q1Photo, globalPdf];

  const questions = [
    { id: 'q1', audio_attachment_id: 'att-a1' },
    { id: 'q2', audio_attachment_id: 'att-a1' },
    { id: 'q3', audio_attachment_id: 'att-a2' },
  ];

  const [q1, , q3] = questions;
  assert.ok(q1 && q3);

  assert.deepEqual(
    resolveQuestionAttachments(q1, all).map((a) => a.id),
    ['att-a1', 'att-img1'],
  );
  assert.deepEqual(
    resolveQuestionAttachments(q3, all).map((a) => a.id),
    ['att-a2'],
  );
  assert.deepEqual(
    resolveGlobalPaperAttachments(questions, all).map((a) => a.id),
    ['att-pdf'],
  );
});

test('computeRubricCriterionPercent, buildHighlightedErrorSegments (XSS-safe), and summarizePostSubmitLoop work cleanly', () => {
  assert.equal(computeRubricCriterionPercent(3, 4), 75);
  assert.equal(computeRubricCriterionPercent(5, 4), 100);
  assert.equal(computeRubricCriterionPercent(1, 0), 0);

  const rawText = 'Yesterday I go to <script>alert(1)</script> Da Lat and traffic jam was bad.';
  const segments = buildHighlightedErrorSegments(rawText, [
    {
      quote: 'Yesterday I go',
      correction: 'Yesterday I went',
      explanation: 'Quá khứ đơn',
      category: 'grammar',
    },
    {
      quote: 'traffic jam',
      correction: 'traffic congestion',
      explanation: 'Từ vựng học thuật',
      category: 'vocabulary',
    },
  ]);

  assert.equal(segments.map((s) => s.text).join(''), rawText);
  assert.equal(segments.filter((s) => Boolean(s.error)).length, 2);
  assert.equal(segments[0]?.error?.correction, 'Yesterday I went');

  const loop = summarizePostSubmitLoop({
    skill_percents: { writing: 65, reading: 80 },
    weak_topics: ['Grammatical Accuracy'],
    weak_criteria: [{ skill: 'writing', criterion_code: 'grammar', title: 'Grammar', percent: 55 }],
    fsrs_cards_created: 4,
    kg_synced: true,
    pce_synced: true,
    completed_at: '2026-12-06T03:00:00.000Z',
  });
  assert.equal(loop.fsrsLabel, '+4 thẻ ôn tập mới');
  assert.equal(loop.kgSynced, true);
  assert.equal(loop.pceSynced, true);
  assert.equal(loop.skillEntries.length, 2);
});

test('serializeTeacherStudioQuestions preserves question id, rubric, and audio_attachment_id and computeCatProgressSummary computes confidence', () => {
  const serialized = serializeTeacherStudioQuestions([
    {
      id: 'q-existing-1',
      skill: 'listening',
      question_type: 'mcq',
      passage: '',
      prompt: 'What is the speaker announcing?',
      options: [
        { key: 'A', text: 'Schedule change' },
        { key: 'B', text: 'Holiday bonus' },
      ],
      correct_answer: 'A',
      explanation: 'Clear in sentence 2.',
      points: 2,
      audio_attachment_id: 'att-audio-1',
      transcript: 'Good morning everyone...',
      provenance: 'retrieved',
      source_paper_id: 'src-paper-1',
    },
    {
      id: 'q-existing-2',
      skill: 'writing',
      question_type: 'essay',
      passage: '',
      prompt: 'Write 150 words on remote work.',
      options: [],
      correct_answer: '',
      explanation: '',
      points: 5,
      rubric: {
        scale: 'ielts_band',
        criteria: [
          { code: 'tr', title: 'Task Response', description: 'Answers prompt', max_points: 5 },
        ],
      },
    },
  ]);

  assert.equal(serialized[0]?.id, 'q-existing-1');
  assert.equal(serialized[0]?.audio_attachment_id, 'att-audio-1');
  assert.equal(serialized[0]?.transcript, 'Good morning everyone...');
  assert.equal(serialized[0]?.provenance, 'retrieved');
  assert.equal(serialized[1]?.id, 'q-existing-2');
  assert.equal(serialized[1]?.correct_answer, null);
  assert.equal(serialized[1]?.rubric?.criteria[0]?.code, 'tr');

  const cat = computeCatProgressSummary({
    target_track: 'ielts',
    focus_skills: ['listening', 'reading'],
    theta: 0.45,
    se: 0.42,
    estimated_cefr: 'B2',
    confidence_percent: 58,
    answered_count: 5,
    min_items: 6,
    max_items: 16,
    se_threshold: 0.35,
    is_complete: false,
    current_question_id: 'q-6',
    history: [
      {
        question_id: 'q-1',
        paper_id: 'p-1',
        skill: 'reading',
        cefr_level: 'B1',
        exam_track: 'ielts',
        b: -0.5,
        is_correct: true,
        theta_after: 0.3,
        se_after: 0.72,
      },
      {
        question_id: 'q-2',
        paper_id: 'p-2',
        skill: 'listening',
        cefr_level: 'B2',
        exam_track: 'ielts',
        b: 0.4,
        is_correct: true,
        theta_after: 0.45,
        se_after: 0.42,
      },
    ],
  });
  assert.equal(cat.estimatedCefr, 'B2');
  assert.equal(cat.confidencePercent, 58);
  assert.equal(cat.cefrTrail.length, 2);
  assert.equal(cat.answeredCount, 5);
});

test('extractTeacherKgWeakTopics extracts up to 4 deduplicated weak KG topics with node fallback', () => {
  assert.deepEqual(extractTeacherKgWeakTopics(null), []);
  assert.deepEqual(extractTeacherKgWeakTopics(undefined), []);
  assert.deepEqual(extractTeacherKgWeakTopics({ summary: { top_weaknesses: [] }, nodes: [] }), []);

  // Deduplicates summary.top_weaknesses and caps at 4
  const fromSummary = extractTeacherKgWeakTopics({
    summary: {
      top_weaknesses: [
        '  Viết: Coherence & Cohesion  ',
        'viết: coherence & cohesion',
        'Nghe: Part 4 Talks',
        'Đọc: Inference',
        'Nói: Pronunciation',
        'Extra 5th weakness',
      ],
    },
    nodes: [],
  });
  assert.deepEqual(fromSummary, [
    'Viết: Coherence & Cohesion',
    'Nghe: Part 4 Talks',
    'Đọc: Inference',
    'Nói: Pronunciation',
  ]);

  // Supplements partial summary.top_weaknesses from weak nodes sorted weakest-first, ignoring center & mastered
  const withFallback = extractTeacherKgWeakTopics({
    summary: {
      top_weaknesses: ['Viết: Coherence & Cohesion'],
    },
    nodes: [
      {
        kind: 'center',
        skill: null,
        mastery_state: 'weak',
        mastery_score: 10,
        label: 'IELTS 6.5',
        short_label: 'IELTS 6.5',
      },
      {
        kind: 'criterion',
        skill: 'writing',
        mastery_state: 'weak',
        mastery_score: 35,
        label: 'Coherence & Cohesion',
        short_label: 'Coherence & Cohesion',
      },
      {
        kind: 'criterion',
        skill: 'reading',
        mastery_state: 'mastered',
        mastery_score: 90,
        label: 'Skimming',
        short_label: 'Skimming',
      },
      {
        kind: 'criterion',
        skill: 'listening',
        mastery_state: 'weak',
        mastery_score: 48,
        label: 'Listening Distractors',
        short_label: 'Distractors',
      },
      {
        kind: 'lesson_error',
        skill: 'speaking',
        mastery_state: 'weak',
        mastery_score: 28,
        label: 'Past tense endings',
        short_label: 'Past tense',
      },
      {
        kind: 'skill',
        skill: 'writing',
        mastery_state: 'weak',
        mastery_score: 40,
        label: 'Kỹ năng Viết',
        short_label: 'Viết',
      },
    ],
  });
  assert.deepEqual(withFallback, [
    'Viết: Coherence & Cohesion',
    'Nói: Past tense',
    'Kỹ năng Viết',
    'Nghe: Distractors',
  ]);

  // Regression: real backend skill nodes have label="Kỹ năng Viết" and short_label="Viết".
  // When summary.top_weaknesses already lists "Kỹ năng Viết", node fallback must NOT append a duplicate "Viết".
  const skillNoDup = extractTeacherKgWeakTopics({
    summary: {
      top_weaknesses: ['Kỹ năng Viết'],
    },
    nodes: [
      {
        kind: 'skill',
        skill: 'writing',
        mastery_state: 'weak',
        mastery_score: 40,
        label: 'Kỹ năng Viết',
        short_label: 'Viết',
      },
      {
        kind: 'criterion',
        skill: 'reading',
        mastery_state: 'weak',
        mastery_score: 45,
        label: 'Inference Questions',
        short_label: 'Inference',
      },
    ],
  });
  assert.deepEqual(skillNoDup, ['Kỹ năng Viết', 'Đọc: Inference']);
  assert.deepEqual(extractTeacherKgWeakTopics({ summary: { top_weaknesses: ['A'] } }, 0), []);
});

test('BUG-24: clampExamDurationInput clamps typed exam duration cleanly on blur/submit', () => {
  assert.equal(clampExamDurationInput('', 5, 120, 20), 20);
  assert.equal(clampExamDurationInput('   ', 5, 120, 20), 20);
  assert.equal(clampExamDurationInput('1', 5, 120, 20), 5);
  assert.equal(clampExamDurationInput('4', 5, 120, 20), 5);
  assert.equal(clampExamDurationInput('45', 5, 120, 20), 45);
  assert.equal(clampExamDurationInput('250', 5, 120, 20), 120);
  assert.equal(clampExamDurationInput('180', 5, 180, 20), 180);
  assert.equal(clampExamDurationInput('abc', 5, 120, 20), 20);
});
