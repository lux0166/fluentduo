import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AI_REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from '../src/api';
import {
  classifyExamAttachmentKind,
  computeAttemptProgress,
  formatCountdownSeconds,
  getRemainingSeconds,
  resolveExamTrackLabel,
  resolveGlobalPaperAttachments,
  resolveQuestionAttachments,
  resolveQuestionStatus,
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
