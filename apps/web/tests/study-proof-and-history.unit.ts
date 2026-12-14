import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  mergeScratchpadRemoteUpdate,
  parseScratchpadResponse,
  reconcileScratchpadLoad,
} from '../src/classroom-scratchpad';
import {
  HISTORY_MODAL_TYPES,
  historyActions,
  historyMasteryDecisionLabels,
  historyReviewRatingLabels,
  historyTypes,
} from '../src/history-data';
import {
  createEmptyActivityCounts,
  filterStudyActivitiesByKind,
  isValidStudyActivitiesResponse,
  resolveStudyActivityHref,
  STUDY_ACTIVITY_KIND_LABELS,
  STUDY_ACTIVITY_KIND_ORDER,
  type StudyActivityItem,
} from '../src/study-activity-utils';
import { TeacherStudentInsightsContent } from '../src/teacher-student-insights';
import type { StudySummaryOutput } from '../src/progress-timeline-api';

const ENROLLMENT_ID = '00000000-0000-4000-8000-000000000011';
const ENTITY_ID = '00000000-0000-4000-8000-000000000022';

test('resolveStudyActivityHref builds verified student and teacher deep-links for every study activity kind', () => {
  assert.equal(
    resolveStudyActivityHref({ kind: 'lesson', entity_id: ENTITY_ID }, ENROLLMENT_ID, 'student'),
    `/student/lich-hoc/${ENTITY_ID}?ho-so=${ENROLLMENT_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'assignment', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'student',
    ),
    `/student/bai-tap/${ENTITY_ID}?ho-so=${ENROLLMENT_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'ai_practice', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'student',
    ),
    `/student/tu-luyen?ho-so=${ENROLLMENT_ID}&phien=${ENTITY_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'ai_conversation', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'student',
    ),
    `/student/tu-luyen?ho-so=${ENROLLMENT_ID}&che-do=tro-chuyen`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'review_log', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'student',
    ),
    `/student/on-tap?ho-so=${ENROLLMENT_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref({ kind: 'exam', entity_id: ENTITY_ID }, ENROLLMENT_ID, 'student'),
    `/student/de-thi/lam-bai/${ENTITY_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'pce_evaluation', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'student',
    ),
    `/student/lo-trinh?ho-so=${ENROLLMENT_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'assessment', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'student',
    ),
    `/student/nang-luc?ho-so=${ENROLLMENT_ID}&danh-gia=${ENTITY_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'learning_plan', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'student',
    ),
    `/student/lo-trinh?ho-so=${ENROLLMENT_ID}&lo-trinh=${ENTITY_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'goal_evidence', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'student',
    ),
    `/student/lo-trinh?ho-so=${ENROLLMENT_ID}`,
  );

  // Teacher deep-links
  assert.equal(
    resolveStudyActivityHref({ kind: 'lesson', entity_id: ENTITY_ID }, ENROLLMENT_ID, 'teacher'),
    `/teacher/buoi-hoc/${ENTITY_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'assignment', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'teacher',
    ),
    `/teacher/hoc-vien/bai-tap/${ENTITY_ID}?ho-so=${ENROLLMENT_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref({ kind: 'exam', entity_id: ENTITY_ID }, ENROLLMENT_ID, 'teacher'),
    '/teacher/de-thi',
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'assessment', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'teacher',
    ),
    `/teacher/danh-gia?ho-so=${ENROLLMENT_ID}&danh-gia=${ENTITY_ID}`,
  );
  assert.equal(
    resolveStudyActivityHref(
      { kind: 'ai_conversation', entity_id: ENTITY_ID },
      ENROLLMENT_ID,
      'teacher',
    ),
    null,
  );
});

test('isValidStudyActivitiesResponse and filterStudyActivitiesByKind guard malformed payloads cleanly', () => {
  assert.equal(isValidStudyActivitiesResponse(null), false);
  assert.equal(isValidStudyActivitiesResponse({ items: [], next_cursor: null }), false);
  assert.equal(
    isValidStudyActivitiesResponse({
      enrollment_id: ENROLLMENT_ID,
      date: '2026-11-24',
      from: '2026-11-23T17:00:00.000Z',
      to: '2026-11-24T17:00:00.000Z',
      total_count: 1,
      counts_by_kind: { ...createEmptyActivityCounts(), exam: 1 },
      items: [],
    }),
    true,
  );

  const sampleItems: StudyActivityItem[] = [
    {
      id: '1',
      kind: 'ai_practice',
      entity_id: ENTITY_ID,
      occurred_at: '2026-11-24T08:00:00.000Z',
      title: 'Reading Passage',
      skill: 'reading',
      result_label: 'Band 6,5/9',
      score: 6.5,
      score_max: 9,
      unit_label: 'band',
      status: 'succeeded',
    },
    {
      id: '2',
      kind: 'exam',
      entity_id: ENTITY_ID,
      occurred_at: '2026-11-24T07:00:00.000Z',
      title: 'Mock Test 1',
      skill: null,
      result_label: '80% (8/10)',
      score: 80,
      score_max: 100,
      unit_label: '%',
      status: 'graded',
    },
  ];
  assert.equal(filterStudyActivitiesByKind(sampleItems, 'all').length, 2);
  assert.equal(filterStudyActivitiesByKind(sampleItems, 'exam').length, 1);
  assert.equal(filterStudyActivitiesByKind(sampleItems, 'review_log').length, 0);
});

test('Student-facing activity and history labels use pure natural Vietnamese without raw technical acronyms', () => {
  const forbidden = /\b(FSRS|PCE|IANA|PDPD)\b/i;

  for (const kind of STUDY_ACTIVITY_KIND_ORDER) {
    assert.ok(STUDY_ACTIVITY_KIND_LABELS[kind].length > 0);
    assert.doesNotMatch(STUDY_ACTIVITY_KIND_LABELS[kind], forbidden);
  }
  for (const label of Object.values(historyTypes)) {
    assert.doesNotMatch(label, forbidden);
  }
  for (const label of Object.values(historyActions)) {
    assert.doesNotMatch(label, forbidden);
  }
  for (const label of Object.values(historyReviewRatingLabels)) {
    assert.doesNotMatch(label, forbidden);
  }
  for (const label of Object.values(historyMasteryDecisionLabels)) {
    assert.doesNotMatch(label, forbidden);
  }

  // Self-study types must not be marked as legacy HistoryResource modal types
  for (const selfStudyType of [
    'ai_practice',
    'ai_conversation',
    'review_log',
    'exam',
    'pce_evaluation',
  ]) {
    assert.equal(HISTORY_MODAL_TYPES.has(selfStudyType), false);
    assert.equal(Object.hasOwn(historyTypes, selfStudyType), true);
  }

  const drilldownSrc = readFileSync(
    path.join(import.meta.dirname, '..', 'src', 'heatmap-day-drilldown.tsx'),
    'utf8',
  );
  assert.doesNotMatch(drilldownSrc, forbidden);
});

test('TeacherStudentInsightsContent renders interactive heatmap gridcells and natural Vietnamese vocab label', () => {
  const studySummary: StudySummaryOutput = {
    enrollment_id: ENROLLMENT_ID,
    as_of_date: '2026-11-24',
    timezone: 'Asia/Ho_Chi_Minh',
    streak: {
      current_streak_days: 4,
      longest_streak_days: 8,
      studied_today: true,
      last_activity_date: '2026-11-24',
    },
    weekly_goal: {
      week_start_date: '2026-11-23',
      week_end_date: '2026-11-29',
      target_days: 4,
      active_days: 2,
      remaining_days: 2,
      goal_met: false,
      days: [
        { date: '2026-11-23', is_today: false, is_future: false, active: true, activity_count: 1 },
        { date: '2026-11-24', is_today: true, is_future: false, active: true, activity_count: 3 },
      ],
    },
    roadmap: {
      phase: 'active_plan',
      plan_id: null,
      plan_revision: null,
      plan_goal: null,
      completion_percent: 50,
      completed_goals: 1,
      total_goals: 2,
      overdue_goals: 0,
      focus_goal: null,
      reassessment_due: false,
    },
    daily_plan: {
      estimated_total_minutes: 10,
      completed_steps: 1,
      total_steps: 2,
      steps: [],
    },
    vocab_deck: {
      due_count: 3,
      active_count: 10,
      mastered_count: 6,
      learner_saved_count: 4,
      reviewed_today_count: 2,
    },
    skill_progress: [],
    activity_heatmap: [{ date: '2026-11-24', activity_count: 3 }],
    total_study_minutes: 120,
    total_lessons_completed: 2,
    all_time_active_days: 5,
  };

  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherStudentInsightsContent, {
        enrollmentId: ENROLLMENT_ID,
        activeTab: 'study_summary',
        onSelectTab: () => undefined,
        studySummary,
      }),
    ),
  );
  assert.match(html, /teacher-study-heatmap/);
  assert.match(html, /role="gridcell"/);
  assert.match(html, /data-heatmap-date="2026-11-24"/);
  assert.equal(html.match(/role="gridcell"[^>]*tabindex="0"/g)?.length, 1);
  assert.match(html, /Sổ từ ôn tập/);
  assert.doesNotMatch(html, /Sổ từ FSRS/);
});

test('ClassroomScratchpad payload parser and reconciler tolerate malformed responses without throwing', () => {
  assert.equal(parseScratchpadResponse(null), null);
  assert.equal(parseScratchpadResponse({ items: [], next_cursor: null }), null);

  const parsed = parseScratchpadResponse({
    lesson_id: ENTITY_ID,
    shared_notes: 'Ôn lại cách nhấn trọng âm.',
    vocab_items: [{ term: 'coherence', meaning: 'tính mạch lạc' }, { bad: true }],
    version: 3,
    updated_by: 'teacher-1',
    updated_at: '2026-11-24T10:00:00.000Z',
  });
  assert.ok(parsed);
  assert.equal(parsed.vocab_items.length, 1);
  assert.equal(parsed.vocab_items[0]?.term, 'coherence');

  const malformed = { items: [], next_cursor: null } as unknown as Parameters<
    typeof reconcileScratchpadLoad
  >[1];
  const reconciled = reconcileScratchpadLoad(
    { shared_notes: '', vocab_items: [], version: 0, dirty: false },
    malformed,
    { lessonChanged: true, forceReload: false },
  );
  assert.equal(reconciled.state.shared_notes, '');
  assert.deepEqual(reconciled.state.vocab_items, []);
  assert.equal(reconciled.state.version, 0);

  const merged = mergeScratchpadRemoteUpdate(
    { shared_notes: 'cũ', vocab_items: [], version: 1, dirty: false },
    { version: 2 },
  );
  assert.equal(merged.conflict, false);
  assert.equal(merged.state.shared_notes, '');
  assert.deepEqual(merged.state.vocab_items, []);

  // Verify LessonDisputeActions does not render a duplicate LessonAttendanceLogCard alongside StudentLessonDetail
  const disputeModalSrc = readFileSync(
    path.join(import.meta.dirname, '..', 'src', 'lesson-dispute-modal.tsx'),
    'utf8',
  );
  assert.doesNotMatch(disputeModalSrc, /<LessonAttendanceLogCard/);
});
