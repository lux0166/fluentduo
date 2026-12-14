import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  buildExamAttemptLaunchUrl,
  canPracticeExamPaper,
  countExamAttemptsByStatus,
  derivePaperSkillShortcuts,
  filterExamAttemptsByStatus,
  formatExamSkillListShort,
  getResumableExamAttempts,
  isSubmittedExamAttemptStatus,
  parseFocusSkillParam,
  resolveExamAttemptModeLabel,
  resolveExamAttemptModeMeta,
  resolveExamAttemptResultSummary,
  resolveExamAttemptSkills,
  type ExamAttempt,
  type ExamPaperSummary,
} from '../src/exams/exams-utils';

type AttemptFixture = Pick<
  ExamAttempt,
  | 'id'
  | 'paper_id'
  | 'status'
  | 'attempt_mode'
  | 'started_at'
  | 'percent_score'
  | 'total_score'
  | 'auto_score'
  | 'max_score'
  | 'passed'
  | 'needs_teacher_review'
  | 'post_submit_summary'
  | 'adaptive_summary'
>;

function makeAttempt(overrides: Partial<AttemptFixture> & { id: string }): AttemptFixture {
  return {
    paper_id: 'paper-1',
    status: 'graded',
    attempt_mode: 'exam',
    started_at: '2026-12-10T08:00:00.000Z',
    percent_score: 80,
    total_score: 16,
    auto_score: 16,
    max_score: 20,
    passed: true,
    needs_teacher_review: false,
    post_submit_summary: null,
    adaptive_summary: null,
    ...overrides,
  };
}

test('derivePaperSkillShortcuts orders L/R/W/S and never fabricates missing skill scores', () => {
  const fullPaper: Pick<ExamPaperSummary, 'id' | 'focus_skills' | 'best_percent'> = {
    id: 'paper-full',
    focus_skills: ['speaking', 'writing', 'reading', 'listening'],
    best_percent: 82,
  };

  const attempts: AttemptFixture[] = [
    makeAttempt({
      id: 'att-1',
      paper_id: 'paper-full',
      status: 'graded',
      percent_score: 74,
      post_submit_summary: {
        skill_percents: { listening: 70, reading: 78 },
        weak_topics: [],
        weak_criteria: [],
        fsrs_cards_created: 0,
        kg_synced: true,
        pce_synced: true,
        completed_at: '2026-12-10T09:00:00.000Z',
      },
    }),
    makeAttempt({
      id: 'att-2',
      paper_id: 'paper-full',
      status: 'submitted',
      percent_score: 82,
      post_submit_summary: {
        skill_percents: { listening: 85.4, reading: 72 },
        weak_topics: [],
        weak_criteria: [],
        fsrs_cards_created: 0,
        kg_synced: true,
        pce_synced: true,
        completed_at: '2026-12-11T09:00:00.000Z',
      },
    }),
    // In-progress attempt must NEVER contribute to best skill scores
    makeAttempt({
      id: 'att-3',
      paper_id: 'paper-full',
      status: 'in_progress',
      percent_score: 100,
      post_submit_summary: {
        skill_percents: { writing: 99, speaking: 99 },
        weak_topics: [],
        weak_criteria: [],
        fsrs_cards_created: 0,
        kg_synced: false,
        pce_synced: false,
        completed_at: '2026-12-12T09:00:00.000Z',
      },
    }),
    // Different paper must be ignored
    makeAttempt({
      id: 'att-other',
      paper_id: 'paper-other',
      status: 'graded',
      post_submit_summary: {
        skill_percents: { writing: 95 },
        weak_topics: [],
        weak_criteria: [],
        fsrs_cards_created: 0,
        kg_synced: true,
        pce_synced: true,
        completed_at: '2026-12-12T09:00:00.000Z',
      },
    }),
  ];

  const shortcuts = derivePaperSkillShortcuts(fullPaper, attempts);
  assert.deepEqual(
    shortcuts.map((s) => ({
      code: s.code,
      chipLabel: s.chipLabel,
      bestPercent: s.bestPercent,
      scoreDisplay: s.scoreDisplay,
    })),
    [
      { code: 'L', chipLabel: 'Nghe (L)', bestPercent: 85, scoreDisplay: '85%' },
      { code: 'R', chipLabel: 'Đọc (R)', bestPercent: 78, scoreDisplay: '78%' },
      { code: 'W', chipLabel: 'Viết (W)', bestPercent: null, scoreDisplay: '—' },
      { code: 'S', chipLabel: 'Nói (S)', bestPercent: null, scoreDisplay: '—' },
    ],
  );

  // Single-skill paper honestly falls back to paper best_percent / attempt percent_score
  const singleReading: Pick<ExamPaperSummary, 'id' | 'focus_skills' | 'best_percent'> = {
    id: 'paper-reading',
    focus_skills: ['reading'],
    best_percent: 88,
  };
  const singleShortcuts = derivePaperSkillShortcuts(singleReading, []);
  assert.deepEqual(singleShortcuts, [
    {
      skill: 'reading',
      code: 'R',
      label: 'Đọc',
      chipLabel: 'Đọc (R)',
      bestPercent: 88,
      scoreDisplay: '88%',
    },
  ]);

  // Paper with no attempts and null best_percent yields '—'
  const unattempted: Pick<ExamPaperSummary, 'id' | 'focus_skills' | 'best_percent'> = {
    id: 'paper-new',
    focus_skills: ['listening'],
    best_percent: null,
  };
  assert.equal(derivePaperSkillShortcuts(unattempted, [])[0]?.scoreDisplay, '—');
  assert.deepEqual(
    derivePaperSkillShortcuts({ id: 'empty', focus_skills: [], best_percent: null }, []),
    [],
  );
});

test('exam mode metadata distinguishes Thi thử vs Luyện tập and enforces practice policy', () => {
  assert.equal(resolveExamAttemptModeLabel('exam'), 'Thi thử');
  assert.equal(resolveExamAttemptModeLabel('practice'), 'Luyện tập');
  assert.equal(resolveExamAttemptModeLabel('retry_wrong'), 'Ôn câu sai');
  assert.equal(resolveExamAttemptModeLabel('adaptive'), 'Thích ứng');

  assert.equal(resolveExamAttemptModeMeta('exam').countsTowardProgress, true);
  assert.equal(resolveExamAttemptModeMeta('practice').countsTowardProgress, false);

  assert.equal(
    canPracticeExamPaper({ visibility: 'library', source_type: 'bank', attempts_count: 0 }),
    true,
  );
  assert.equal(
    canPracticeExamPaper({ visibility: 'private', source_type: 'ai', attempts_count: 0 }),
    true,
  );
  assert.equal(
    canPracticeExamPaper({ visibility: 'assigned', source_type: 'teacher', attempts_count: 0 }),
    false,
  );
  assert.equal(
    canPracticeExamPaper({ visibility: 'assigned', source_type: 'teacher', attempts_count: 1 }),
    true,
  );

  assert.equal(buildExamAttemptLaunchUrl('att-1'), '/student/de-thi/lam-bai/att-1');
  assert.equal(
    buildExamAttemptLaunchUrl('att-1', 'writing'),
    '/student/de-thi/lam-bai/att-1?ky-nang=writing',
  );
  assert.equal(parseFocusSkillParam('Listening'), 'listening');
  assert.equal(parseFocusSkillParam('writing'), 'writing');
  assert.equal(parseFocusSkillParam('invalid'), null);
  assert.equal(parseFocusSkillParam(null), null);
});

test('attempt history filters status buckets, orders resumable attempts, and formats skills & results', () => {
  const attempts: AttemptFixture[] = [
    makeAttempt({
      id: 'att-ip-old',
      status: 'in_progress',
      attempt_mode: 'practice',
      started_at: '2026-12-10T08:00:00.000Z',
    }),
    makeAttempt({
      id: 'att-graded',
      status: 'graded',
      attempt_mode: 'exam',
      started_at: '2026-12-11T08:00:00.000Z',
      percent_score: 90,
      total_score: 18,
      max_score: 20,
      passed: true,
    }),
    makeAttempt({
      id: 'att-sub-pending',
      status: 'submitted',
      attempt_mode: 'exam',
      started_at: '2026-12-12T08:00:00.000Z',
      needs_teacher_review: true,
      auto_score: 12,
      max_score: 20,
    }),
    makeAttempt({
      id: 'att-expired',
      status: 'expired',
      attempt_mode: 'exam',
      started_at: '2026-12-09T08:00:00.000Z',
      percent_score: 40,
      total_score: 8,
      max_score: 20,
      passed: false,
    }),
    makeAttempt({
      id: 'att-ip-new',
      status: 'in_progress',
      attempt_mode: 'exam',
      started_at: '2026-12-13T10:00:00.000Z',
    }),
  ];

  assert.equal(isSubmittedExamAttemptStatus('in_progress'), false);
  assert.equal(isSubmittedExamAttemptStatus('submitted'), true);
  assert.equal(isSubmittedExamAttemptStatus('graded'), true);
  assert.equal(isSubmittedExamAttemptStatus('expired'), true);

  assert.deepEqual(countExamAttemptsByStatus(attempts), {
    all: 5,
    submitted: 3,
    inProgress: 2,
  });

  assert.equal(filterExamAttemptsByStatus(attempts, 'all').length, 5);
  assert.deepEqual(
    filterExamAttemptsByStatus(attempts, 'in_progress').map((a) => a.id),
    ['att-ip-old', 'att-ip-new'],
  );
  assert.deepEqual(
    filterExamAttemptsByStatus(attempts, 'submitted').map((a) => a.id),
    ['att-graded', 'att-sub-pending', 'att-expired'],
  );

  // Resumable strip sorts newest in_progress first and respects limit
  assert.deepEqual(
    getResumableExamAttempts(attempts, 1).map((a) => a.id),
    ['att-ip-new'],
  );
  assert.deepEqual(
    getResumableExamAttempts(attempts, 3).map((a) => a.id),
    ['att-ip-new', 'att-ip-old'],
  );

  // Skill resolution fallback chain: adaptive_summary -> post_submit_summary -> paper map
  const papersById = new Map<string, Pick<ExamPaperSummary, 'focus_skills'>>([
    ['paper-1', { focus_skills: ['writing', 'listening'] }],
  ]);
  const [attIpOld, attGraded, attSubPending, attExpired] = attempts;
  assert.ok(attIpOld && attGraded && attSubPending && attExpired);

  assert.deepEqual(resolveExamAttemptSkills(attIpOld, papersById), ['listening', 'writing']);
  assert.equal(
    formatExamSkillListShort(resolveExamAttemptSkills(attIpOld, papersById)),
    'Nghe (L), Viết (W)',
  );
  assert.equal(formatExamSkillListShort([]), '—');

  // Result summaries
  assert.deepEqual(resolveExamAttemptResultSummary(attIpOld), {
    label: 'Đang làm',
    detail: null,
    badgeVariant: 'warning',
  });
  assert.deepEqual(resolveExamAttemptResultSummary(attSubPending), {
    label: '12/20 điểm',
    detail: 'Chờ chấm tự luận',
    badgeVariant: 'info',
  });
  assert.deepEqual(resolveExamAttemptResultSummary(attGraded), {
    label: '90%',
    detail: '18/20 điểm',
    badgeVariant: 'success',
  });
  assert.deepEqual(resolveExamAttemptResultSummary(attExpired), {
    label: '40%',
    detail: '8/20 điểm',
    badgeVariant: 'secondary',
  });
});

test('Sprint 2 source guard: zero FSRS jargon in student.tsx and ClickableTextWithLookup wired to lesson notes & journal', () => {
  const srcRoot = resolve(import.meta.dirname, '../src');
  const studentSrc = readFileSync(resolve(srcRoot, 'student.tsx'), 'utf8');
  assert.equal(/\bFSRS\b/i.test(studentSrc), false, 'student.tsx must not contain raw FSRS jargon');
  assert.ok(studentSrc.includes("title: 'Ôn tập & Sổ tay'"));
  assert.ok(
    studentSrc.includes(
      "description: 'Ôn từ vựng theo lịch nhắc thông minh và xem lại lỗi từ buổi học 1–1.'",
    ),
  );

  const lessonNotesSrc = readFileSync(resolve(srcRoot, 'lesson-notes.tsx'), 'utf8');
  assert.ok(lessonNotesSrc.includes('ClickableTextWithLookup'));

  const journalSrc = readFileSync(resolve(srcRoot, 'learning-journal.tsx'), 'utf8');
  assert.ok(journalSrc.includes('ClickableTextWithLookup'));
  assert.ok(journalSrc.includes('journal-lesson-notes-toggle'));

  const examsHubSrc = readFileSync(resolve(srcRoot, 'exams/student-exams-hub.tsx'), 'utf8');
  assert.ok(examsHubSrc.includes('exams-attempt-history'));
  assert.ok(examsHubSrc.includes('exams-in-progress-strip'));
  assert.ok(examsHubSrc.includes('exam-mode-selector-dialog'));
  assert.equal(/\bFSRS\b/i.test(examsHubSrc), false);
  assert.equal(/Knowledge Graph/i.test(examsHubSrc), false);
});
