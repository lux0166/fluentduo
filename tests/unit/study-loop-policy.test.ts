import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  buildDailyStudyPlan,
  computeActivityHeatmap,
  computeActivityHeatmapWindow,
  computePracticeSkillProgress,
  computeStudyStreak,
  computeWeeklyStudyWindow,
  resolveRoadmapFocus,
  toVietnamDateKey,
} from '../../apps/api/src/modules/ai/domain/study-loop-policy';
import type { StageSummaryLike } from '../../apps/api/src/modules/ai/domain/study-loop-policy';
import type { PracticeRecommendationItem } from '../../apps/api/src/modules/ai/ai-practice.dto';

function makeSummary(items: StageSummaryLike['items']): StageSummaryLike {
  const completed = items.filter((i) => i.status === 'completed').length;
  const in_progress = items.filter((i) => i.status === 'in_progress').length;
  const overdue = items.filter((i) => i.overdue).length;
  return {
    items,
    summary: {
      total: items.length,
      completed,
      in_progress,
      not_started: items.length - completed - in_progress,
      overdue,
      completion_percent: items.length ? Math.round((completed / items.length) * 10000) / 100 : 0,
    },
  };
}

test('toVietnamDateKey handles UTC+7 midnight boundary accurately', () => {
  assert.equal(toVietnamDateKey('2026-11-19T16:59:59.000Z'), '2026-11-19');
  assert.equal(toVietnamDateKey('2026-11-19T17:00:00.000Z'), '2026-11-20');
});

test('computeStudyStreak handles active today, yesterday grace window, 2-day break, and longest run', () => {
  const now = new Date('2026-11-24T03:00:00Z'); // 2026-11-24 10:00 VN

  // Studied yesterday (23) and 22, not yet today -> keeps streak=2 via grace
  const grace = computeStudyStreak(
    [
      '2026-11-23T10:00:00Z',
      '2026-11-22T10:00:00Z',
      '2026-11-15T10:00:00Z',
      '2026-11-16T10:00:00Z',
      '2026-11-17T10:00:00Z',
      '2026-11-18T10:00:00Z',
    ],
    now,
  );
  assert.equal(grace.studied_today, false);
  assert.equal(grace.current_streak_days, 2);
  assert.equal(grace.longest_streak_days, 4);
  assert.equal(grace.last_activity_date, '2026-11-23');

  // Studied today too -> streak advances to 3
  const todayActive = computeStudyStreak(
    ['2026-11-24T02:00:00Z', '2026-11-23T10:00:00Z', '2026-11-22T10:00:00Z'],
    now,
  );
  assert.equal(todayActive.studied_today, true);
  assert.equal(todayActive.current_streak_days, 3);
  assert.equal(todayActive.longest_streak_days, 3);

  // Last study 2 days ago -> current streak resets to 0
  const broken = computeStudyStreak(['2026-11-22T10:00:00Z', '2026-11-21T10:00:00Z'], now);
  assert.equal(broken.studied_today, false);
  assert.equal(broken.current_streak_days, 0);
  assert.equal(broken.longest_streak_days, 2);
});

test('computeWeeklyStudyWindow aligns Monday to Sunday in Asia/Ho_Chi_Minh across boundary days', () => {
  // 2026-11-23 is Monday, 2026-11-29 is Sunday
  const mondayMorningVn = new Date('2026-11-23T01:00:00Z');
  const monWin = computeWeeklyStudyWindow(
    ['2026-11-22T16:59:59Z', '2026-11-22T17:05:00Z'], // Sun 23:59 VN (prev week) + Mon 00:05 VN (this week)
    4,
    mondayMorningVn,
  );
  assert.equal(monWin.week_start_date, '2026-11-23');
  assert.equal(monWin.week_end_date, '2026-11-29');
  assert.equal(monWin.active_days, 1);
  assert.equal(monWin.remaining_days, 3);
  assert.equal(monWin.goal_met, false);
  assert.equal(monWin.days[0]?.is_today, true);
  assert.equal(monWin.days[0]?.active, true);
  assert.equal(monWin.days[1]?.is_future, true);

  // Sunday VN
  const sundayEveningVn = new Date('2026-11-29T16:30:00Z'); // 23:30 VN Sunday
  const sunWin = computeWeeklyStudyWindow(
    [
      '2026-11-23T05:00:00Z',
      '2026-11-24T05:00:00Z',
      '2026-11-25T05:00:00Z',
      '2026-11-29T05:00:00Z',
    ],
    4,
    sundayEveningVn,
  );
  assert.equal(sunWin.week_start_date, '2026-11-23');
  assert.equal(sunWin.week_end_date, '2026-11-29');
  assert.equal(sunWin.active_days, 4);
  assert.equal(sunWin.remaining_days, 0);
  assert.equal(sunWin.goal_met, true);
  assert.equal(sunWin.days[6]?.is_today, true);
  assert.equal(sunWin.days[6]?.active, true);
});

test('resolveRoadmapFocus covers all phases and selects highest-priority incomplete focus goal', () => {
  const now = new Date('2026-11-24T05:00:00Z');
  const stageSummary = makeSummary([
    {
      item_id: 'g-1',
      sequence_no: 1,
      skill: 'reading',
      objective: 'Hoàn thành Đọc',
      target_date: '2026-11-20',
      status: 'completed',
      overdue: false,
    },
    {
      item_id: 'g-2',
      sequence_no: 2,
      skill: 'speaking',
      objective: 'Luyện Nói Part 2 không ngập ngừng',
      target_date: '2026-11-30',
      status: 'in_progress',
      overdue: false,
    },
    {
      item_id: 'g-3',
      sequence_no: 3,
      skill: 'writing',
      objective: 'Khắc phục lỗi thì quá khứ Task 2',
      target_date: '2026-11-21',
      status: 'not_started',
      overdue: true,
    },
  ]);

  const active = resolveRoadmapFocus({
    enrollmentStatus: 'active',
    onboardingStatus: 'ready',
    publishedPlan: { id: 'p-1', revision: 1, goal: 'IELTS 7.0', stageSummary },
    openReassessmentCheckpoint: null,
    now,
  });
  assert.equal(active.phase, 'active_plan');
  // Overdue goal (g-3) outranks non-overdue in_progress goal (g-2)
  assert.equal(active.focus_goal?.id, 'g-3');
  assert.equal(active.overdue_goals, 1);
  assert.deepEqual(
    active.goals?.map((g) => [g.id, g.status]),
    [
      ['g-1', 'completed'],
      ['g-2', 'in_progress'],
      ['g-3', 'not_started'],
    ],
  );

  assert.equal(
    resolveRoadmapFocus({
      enrollmentStatus: 'closed',
      onboardingStatus: 'ready',
      publishedPlan: { id: 'p-1', revision: 1, goal: 'IELTS 7.0', stageSummary },
      openReassessmentCheckpoint: null,
      now,
    }).phase,
    'closed',
  );
  assert.equal(
    resolveRoadmapFocus({
      enrollmentStatus: 'paused',
      onboardingStatus: 'ready',
      publishedPlan: { id: 'p-1', revision: 1, goal: 'IELTS 7.0', stageSummary },
      openReassessmentCheckpoint: null,
      now,
    }).phase,
    'paused',
  );
  assert.equal(
    resolveRoadmapFocus({
      enrollmentStatus: 'active',
      onboardingStatus: 'awaiting_diagnostic',
      publishedPlan: null,
      openReassessmentCheckpoint: null,
      now,
    }).phase,
    'awaiting_diagnostic',
  );
  assert.equal(
    resolveRoadmapFocus({
      enrollmentStatus: 'active',
      onboardingStatus: 'awaiting_plan',
      publishedPlan: null,
      openReassessmentCheckpoint: null,
      now,
    }).phase,
    'awaiting_plan',
  );
  assert.equal(
    resolveRoadmapFocus({
      enrollmentStatus: 'active',
      onboardingStatus: 'ready',
      publishedPlan: { id: 'p-1', revision: 1, goal: 'IELTS 7.0', stageSummary },
      openReassessmentCheckpoint: {
        id: 'cp-1',
        trigger_kind: 'date',
        due_date: '2026-11-24',
        completed_lessons: null,
        baseline_completed_count: 2,
        completed_lessons_now: 2,
      },
      now,
    }).phase,
    'reassessment_due',
  );
  assert.equal(
    resolveRoadmapFocus({
      enrollmentStatus: 'active',
      onboardingStatus: 'ready',
      publishedPlan: { id: 'p-1', revision: 1, goal: 'IELTS 7.0', stageSummary },
      openReassessmentCheckpoint: {
        id: 'cp-2',
        trigger_kind: 'completed_lessons',
        due_date: null,
        completed_lessons: 4,
        baseline_completed_count: 2,
        completed_lessons_now: 6,
      },
      now,
    }).phase,
    'reassessment_due',
  );

  const completedPlan = resolveRoadmapFocus({
    enrollmentStatus: 'active',
    onboardingStatus: 'ready',
    publishedPlan: {
      id: 'p-1',
      revision: 1,
      goal: 'IELTS 7.0',
      stageSummary: makeSummary([
        {
          item_id: 'g-1',
          sequence_no: 1,
          skill: 'reading',
          objective: 'Done',
          target_date: null,
          status: 'completed',
          overdue: false,
        },
      ]),
    },
    openReassessmentCheckpoint: null,
    now,
  });
  assert.equal(completedPlan.phase, 'plan_completed');
  assert.equal(completedPlan.focus_goal, null);
});

test('buildDailyStudyPlan respects AI disabled, closed enrollment, and completed-today states', () => {
  const now = new Date('2026-11-24T05:00:00Z');
  const activeRoadmap = resolveRoadmapFocus({
    enrollmentStatus: 'active',
    onboardingStatus: 'ready',
    publishedPlan: {
      id: 'p-1',
      revision: 1,
      goal: 'IELTS 7.0',
      stageSummary: makeSummary([
        {
          item_id: 'g-write',
          sequence_no: 1,
          skill: 'writing',
          objective: 'Task 2 coherence',
          target_date: null,
          status: 'in_progress',
          overdue: false,
        },
      ]),
    },
    openReassessmentCheckpoint: null,
    now,
  });

  const disabledRec: PracticeRecommendationItem = {
    recommendation_id: 'rec-1',
    skill: 'writing',
    mode: 'goal_rehearsal',
    difficulty_band: 'core',
    topic_title: 'Task 2 practice',
    rationale: 'Aligned with goal',
    focus_goal_id: 'g-write',
    source_lesson_error_id: null,
    source_takeaway_id: null,
    writing_task_type: 'ielts_writing_task2',
    speaking_part_kind: null,
    runnable: false,
    availability_status: 'ai_disabled',
  };

  const planWithoutAi = buildDailyStudyPlan({
    enrollmentId: 'e-1',
    mentorId: 'm-1',
    hasAvailableCredits: true,
    hasScheduledDiagnosticLesson: false,
    roadmap: activeRoadmap,
    urgentAssignment: null,
    upcomingLesson48h: null,
    dueReviewCount: 3,
    reviewedTodayCount: 0,
    practiceAttemptSkillsToday: [],
    recommendations: [disabledRec],
  });
  assert.equal(planWithoutAi.steps.length, 1);
  assert.equal(planWithoutAi.steps[0]?.kind, 'review_cards');
  assert.equal(planWithoutAi.steps[0]?.status, 'pending');
  assert.ok(planWithoutAi.steps[0]?.action_href.includes('muc=so-tu&den-han=1'));

  const planWithAiDone = buildDailyStudyPlan({
    enrollmentId: 'e-1',
    mentorId: 'm-1',
    hasAvailableCredits: true,
    hasScheduledDiagnosticLesson: false,
    roadmap: activeRoadmap,
    urgentAssignment: {
      id: 'a-1',
      title: 'Writing Task 2',
      submission_state: 'revision_requested',
    },
    upcomingLesson48h: { id: 'l-1', has_student_prep: false },
    dueReviewCount: 0,
    reviewedTodayCount: 2,
    practiceAttemptSkillsToday: ['writing'],
    recommendations: [{ ...disabledRec, runnable: true, availability_status: 'ready' }],
  });
  assert.equal(planWithAiDone.steps.length, 4);
  assert.equal(planWithAiDone.steps[0]?.kind, 'homework_due');
  assert.equal(planWithAiDone.steps[1]?.kind, 'lesson_prep');
  assert.equal(planWithAiDone.steps[2]?.kind, 'review_cards');
  assert.equal(planWithAiDone.steps[2]?.status, 'completed');
  assert.equal(planWithAiDone.steps[3]?.kind, 'ai_practice');
  assert.equal(planWithAiDone.steps[3]?.status, 'completed');

  // Skill mismatch between preferredRec and focus_goal or completed attempt today:
  const crossSkillPlan = buildDailyStudyPlan({
    enrollmentId: 'e-1',
    mentorId: 'm-1',
    hasAvailableCredits: true,
    hasScheduledDiagnosticLesson: false,
    roadmap: activeRoadmap,
    urgentAssignment: null,
    upcomingLesson48h: null,
    dueReviewCount: 0,
    reviewedTodayCount: 0,
    practiceAttemptSkillsToday: ['speaking'],
    recommendations: [
      {
        ...disabledRec,
        recommendation_id: 'rec-read',
        skill: 'reading',
        focus_goal_id: null,
        runnable: true,
        availability_status: 'ready',
      },
    ],
  });
  assert.equal(crossSkillPlan.steps.length, 1);
  assert.equal(crossSkillPlan.steps[0]?.kind, 'ai_practice');
  assert.equal(crossSkillPlan.steps[0]?.status, 'pending');
  assert.ok(!crossSkillPlan.steps[0]?.action_href.includes('muc-tieu='));

  // Daily study plan step copy stays concise and avoids duplicating "Luyện <kỹ năng>: Luyện ..."
  const prefixedTopicPlan = buildDailyStudyPlan({
    enrollmentId: 'e-1',
    mentorId: 'm-1',
    hasAvailableCredits: true,
    hasScheduledDiagnosticLesson: false,
    roadmap: activeRoadmap,
    urgentAssignment: null,
    upcomingLesson48h: { id: 'l-2', has_student_prep: false },
    dueReviewCount: 2,
    reviewedTodayCount: 0,
    practiceAttemptSkillsToday: [],
    recommendations: [
      {
        ...disabledRec,
        topic_title: 'Luyện viết luận IELTS Task 2',
        rationale: 'Rèn lập luận và từ nối tự nhiên.',
        runnable: true,
        availability_status: 'ready',
      },
    ],
  });
  const prepStep = prefixedTopicPlan.steps.find((s) => s.kind === 'lesson_prep');
  const aiStep = prefixedTopicPlan.steps.find((s) => s.kind === 'ai_practice');
  assert.ok(prepStep && prepStep.detail.length <= 50, `prep detail too long: ${prepStep?.detail}`);
  assert.ok(
    aiStep && !/^Luyện [^:]+:\s*Luyện\b/i.test(aiStep.title),
    `duplicate "Luyện" prefix in AI step title: ${aiStep?.title}`,
  );

  // Deduplicates "Luyện đọc theo mục tiêu: ..." so the step title has a single clean colon
  const goalPrefixedPlan = buildDailyStudyPlan({
    enrollmentId: 'e-1',
    mentorId: 'm-1',
    hasAvailableCredits: true,
    hasScheduledDiagnosticLesson: false,
    roadmap: activeRoadmap,
    urgentAssignment: null,
    upcomingLesson48h: null,
    dueReviewCount: 0,
    reviewedTodayCount: 0,
    practiceAttemptSkillsToday: [],
    recommendations: [
      {
        ...disabledRec,
        recommendation_id: 'rec-reading-goal',
        skill: 'reading',
        topic_title: 'Luyện đọc theo mục tiêu: Đọc hiểu văn bản công việc Part 7',
        runnable: true,
        availability_status: 'ready',
      },
    ],
  });
  assert.equal(goalPrefixedPlan.steps[0]?.title, 'Luyện Đọc: Đọc hiểu văn bản công việc Part 7');
});

test('computeStudyStreak accepts YYYY-MM-DD keys directly beyond 62 days', () => {
  const now = new Date('2026-11-24T05:00:00Z');
  const keys: string[] = [];
  for (let i = 0; i < 75; i += 1) {
    const dt = new Date(Date.UTC(2026, 8, 11 + i));
    keys.push(dt.toISOString().slice(0, 10));
  }
  const streak = computeStudyStreak(keys, now);
  assert.equal(streak.current_streak_days, 75);
  assert.equal(streak.longest_streak_days, 75);
  assert.equal(streak.studied_today, true);
});

test('computePracticeSkillProgress builds baseline, latest delta, 8-point cap, and null delta across incompatible rubrics', () => {
  const attempts = Array.from({ length: 10 }, (_, idx) => ({
    skill: 'writing' as const,
    score: 5.0 + idx * 0.25,
    scale_min: 0,
    scale_max: 9,
    unit_label: 'band',
    rubric_version: 'ielts-academic-v1',
    completed_at: `2026-11-${String(10 + idx).padStart(2, '0')}T08:00:00Z`,
  }));
  const mixedAttempts = [
    ...attempts,
    {
      skill: 'reading' as const,
      score: 70,
      scale_min: 0,
      scale_max: 100,
      unit_label: '%',
      rubric_version: 'general-comm-v1',
      completed_at: '2026-11-20T08:00:00Z',
    },
    {
      skill: 'reading' as const,
      score: 6.5,
      scale_min: 0,
      scale_max: 9,
      unit_label: 'band',
      rubric_version: 'ielts-academic-v1',
      completed_at: '2026-11-24T08:00:00Z',
    },
    {
      skill: 'listening' as const,
      score: 6.5,
      scale_min: 0,
      scale_max: 9,
      unit_label: 'band',
      rubric_version: 'ielts-academic-v1',
      completed_at: '2026-11-24T08:00:00Z',
    },
  ];
  const progress = computePracticeSkillProgress(mixedAttempts, [
    { skill: 'writing', score: 5.5, scale_min: 0, scale_max: 9, unit_label: 'band' },
    { skill: 'listening', score: 70, scale_min: 0, scale_max: 100, unit_label: 'điểm' },
  ]);
  const writing = progress.find((item) => item.skill === 'writing');
  const reading = progress.find((item) => item.skill === 'reading');
  const listening = progress.find((item) => item.skill === 'listening');
  const speaking = progress.find((item) => item.skill === 'speaking');
  assert.equal(progress.length, 4);
  assert.equal(writing?.completed_attempts_count, 10);
  assert.equal(writing?.points.length, 8);
  assert.equal(writing?.latest_practice_score, 7.25);
  assert.equal(writing?.previous_practice_score, 7.0);
  assert.equal(writing?.delta, 0.25);
  assert.equal(writing?.baseline_score, 5.5);
  assert.equal(reading?.points.length, 2);
  assert.equal(reading?.delta, null);
  assert.equal(reading?.previous_practice_score, null);
  assert.equal(listening?.delta, null);
  assert.equal(speaking?.completed_attempts_count, 0);
  assert.equal(speaking?.latest_practice_score, null);
});

test('computeActivityHeatmap returns Monday-aligned multi-week daily counts and ignores future dates', () => {
  const now = new Date('2026-12-05T03:00:00Z'); // Saturday 2026-12-05 10:00 VN
  const days = computeActivityHeatmap(
    [
      '2026-12-05T02:00:00Z',
      '2026-12-05T08:00:00Z',
      '2026-12-04T17:30:00Z', // 2026-12-05 00:30 VN -> counts for 2026-12-05
      '2026-12-06T03:00:00Z', // future -> ignored
      '2026-09-14T05:00:00Z', // inside 12-week window
      '2025-01-01T05:00:00Z', // outside window -> ignored
    ],
    now,
    12,
  );
  assert.equal(days.length, 84);
  assert.equal(days[0]?.date, '2026-09-14'); // Monday
  assert.equal(days[days.length - 1]?.date, '2026-12-06'); // Sunday of current week
  assert.equal(days.find((d) => d.date === '2026-12-05')?.activity_count, 3);
  assert.equal(days.find((d) => d.date === '2026-12-06')?.activity_count, 0);
  assert.equal(days.find((d) => d.date === '2026-09-14')?.activity_count, 1);
});

test('computeActivityHeatmap aggregates SQL daily count rows across 36 weeks and handles boundaries', () => {
  // Sunday 2026-12-06 23:30 VN -> current week is 2026-11-30..2026-12-06; 36 weeks starts Monday 2026-03-30
  const sundayVn = new Date('2026-12-06T16:30:00Z');
  const days = computeActivityHeatmap(
    [
      { date_key: '2026-03-29', activity_count: 4 }, // day before 36-week window -> ignored
      { date_key: '2026-03-30', activity_count: 2 }, // exact first Monday of 36-week window
      { date_key: '2026-09-01', activity_count: 5 },
      { date_key: '2026-12-06', activity_count: 2 },
      { date_key: '2026-12-06', activity_count: 3 }, // duplicate date_key accumulates
      { date_key: '2026-12-07', activity_count: 7 }, // future -> ignored
      { date_key: '2026-12-05', activity_count: -3 }, // negative -> clamped to 0
      { date_key: '2026-12-04', activity_count: Number.NaN }, // non-finite -> clamped to 0
    ],
    sundayVn,
  );
  assert.equal(days.length, 252);
  assert.equal(days[0]?.date, '2026-03-30');
  assert.equal(days[0]?.activity_count, 2);
  assert.equal(days[days.length - 1]?.date, '2026-12-06');
  assert.equal(days[days.length - 1]?.activity_count, 5);
  assert.equal(days.find((d) => d.date === '2026-09-01')?.activity_count, 5);
  assert.equal(days.find((d) => d.date === '2026-12-05')?.activity_count, 0);
  assert.equal(days.find((d) => d.date === '2026-12-04')?.activity_count, 0);
  assert.equal(
    days.find((d) => d.date === '2026-03-29'),
    undefined,
  );
});

test('computeActivityHeatmapWindow returns exact UTC+7 SQL bounds across Monday and Sunday edges', () => {
  // Monday 2026-11-23 00:00:00+07:00 = 2026-11-22T17:00:00.000Z
  const monStart = computeActivityHeatmapWindow(new Date('2026-11-22T17:00:00.000Z'), 36);
  assert.equal(monStart.todayKey, '2026-11-23');
  assert.equal(monStart.startDate, '2026-03-23');
  assert.equal(monStart.endDate, '2026-11-29');
  assert.equal(monStart.sinceIso, '2026-03-22T17:00:00.000Z');
  assert.equal(monStart.untilExclusiveIso, '2026-11-23T17:00:00.000Z');

  // Sunday 2026-11-22 23:59:59+07:00 = 2026-11-22T16:59:59.000Z (1 second earlier -> previous week)
  const sunEnd = computeActivityHeatmapWindow(new Date('2026-11-22T16:59:59.000Z'), 36);
  assert.equal(sunEnd.todayKey, '2026-11-22');
  assert.equal(sunEnd.startDate, '2026-03-16');
  assert.equal(sunEnd.endDate, '2026-11-22');
  assert.equal(sunEnd.sinceIso, '2026-03-15T17:00:00.000Z');
  assert.equal(sunEnd.untilExclusiveIso, '2026-11-22T17:00:00.000Z');
});
