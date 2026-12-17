import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  buildTeacherQuickEntries,
  buildTimelineSeriesData,
  formatRosterProgressMeta,
  formatStudyHoursVi,
  formatTimelineSourceLabel,
  isTeacherSecondaryNavPath,
  loadChatUnreadCount,
  loadEnrollmentConversations,
  loadEnrollmentStudySummary,
  loadPlacementAssessment,
  loadProgressTimeline,
  resolveRoadmapTabState,
  type ConversationListOutput,
  type PlacementAssessmentOutput,
  type ProgressTimelineOutput,
  type StudySummaryOutput,
} from '../src/progress-timeline-api';
import { ProgressTimelineChart } from '../src/progress-timeline-chart';
import { LearnerProgressView } from '../src/learner-progress';
import { TeacherStudentInsightsContent } from '../src/teacher-student-insights';
import { DEFAULT_NUMERIC_SCALE_RUBRIC } from '../src/rubric-catalog';
import type { Enrollment } from '../src/api';
import type { TeacherRosterItem } from '../src/teacher-workspace-context';
import type { PceRoadmapResponse, PceStudentCompetencyReportResponse } from '../src/pce/pce-data';

const ENROLLMENT_ID = '11111111-1111-4111-8111-111111111111';
const STUDENT_ID = '22222222-2222-4222-8222-222222222222';
const MENTOR_ID = '33333333-3333-4333-8333-333333333333';

function sampleTimeline(overrides?: Partial<ProgressTimelineOutput>): ProgressTimelineOutput {
  return {
    enrollment_id: ENROLLMENT_ID,
    current_cefr: 'B1',
    target_cefr: 'B2',
    total_completed_lessons: 18,
    total_study_hours: 24.5,
    reassessment_due: true,
    lessons_since_last_assessment: 10,
    recommended_cadence_lessons: 8,
    next_milestone_label: 'Đánh giá định kỳ sau 8 buổi học',
    points: [
      {
        id: 'pt-2',
        recorded_at: '2026-11-20T10:00:00.000Z',
        source: 'assessment',
        label: 'Đánh giá giữa kỳ',
        cefr_level: 'B1',
        overall_score: 68,
        skills: { listening: 70, speaking: 64, reading: 72, writing: 66 },
      },
      {
        id: 'pt-1',
        recorded_at: '2026-10-01T10:00:00.000Z',
        source: 'placement',
        label: 'Đánh giá đầu vào',
        cefr_level: 'A2',
        overall_score: 52,
        skills: { listening: 55, speaking: 48, reading: 56, writing: 49 },
      },
      {
        id: 'pt-3',
        recorded_at: '2026-12-05T10:00:00.000Z',
        source: 'pce_stage5',
        label: 'Đánh giá Module 2',
        cefr_level: 'B1',
        overall_score: 74,
        skills: { listening: 75, speaking: 72, reading: 76, writing: 73 },
      },
    ],
    ...overrides,
  };
}

function sampleEnrollment(): Enrollment {
  return {
    id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    mentor_id: MENTOR_ID,
    course_id: '44444444-4444-4444-8444-444444444444',
    course_title_snapshot: 'IELTS 1-1 Tăng tốc',
    package_units_snapshot: 24,
    agreed_price_vnd: 12000000,
    onboarding_policy_snapshot: 'diagnostic_required',
    onboarding_status: 'ready',
    status: 'active',
    version: 3,
    created_at: '2026-09-15T08:00:00.000Z',
    student_display_name: 'Nguyễn Minh Anh',
  };
}

test('Wave 1 Sprint 5 API loaders call exact contract paths and query params', async (t) => {
  const requestedUrls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    requestedUrls.push(input);
    if (input.includes('/progress/timeline')) {
      return new Response(JSON.stringify(sampleTimeline()), { status: 200 });
    }
    if (input.includes('/placement-assessment')) {
      return new Response(JSON.stringify({ mode: 'deep', session: null }), { status: 200 });
    }
    if (input.includes('/ai-practice/study-summary')) {
      return new Response(JSON.stringify({ enrollment_id: ENROLLMENT_ID }), { status: 200 });
    }
    if (input.includes('/ai-practice/conversations')) {
      return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200 });
    }
    if (input.includes('/chat/unread-count')) {
      return new Response(JSON.stringify({ unread_chat_count: 3, unread_threads_count: 2 }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  const timeline = await loadProgressTimeline(ENROLLMENT_ID);
  assert.equal(timeline.total_study_hours, 24.5);
  assert.equal(timeline.reassessment_due, true);

  await loadPlacementAssessment(ENROLLMENT_ID);
  await loadEnrollmentStudySummary(ENROLLMENT_ID);
  await loadEnrollmentConversations(ENROLLMENT_ID);
  const unread = await loadChatUnreadCount();
  assert.equal(unread.unread_chat_count, 3);
  assert.equal(unread.unread_threads_count, 2);

  assert.equal(
    requestedUrls[0],
    `/api/v1/enrollments/${encodeURIComponent(ENROLLMENT_ID)}/progress/timeline`,
  );
  assert.equal(
    requestedUrls[1],
    `/api/v1/enrollments/${encodeURIComponent(ENROLLMENT_ID)}/placement-assessment`,
  );
  assert.equal(
    requestedUrls[2],
    `/api/v1/ai-practice/study-summary?enrollment_id=${encodeURIComponent(ENROLLMENT_ID)}`,
  );
  assert.equal(
    requestedUrls[3],
    `/api/v1/ai-practice/conversations?enrollment_id=${encodeURIComponent(ENROLLMENT_ID)}&limit=20`,
  );
  assert.equal(requestedUrls[4], '/api/v1/chat/unread-count');
});

test('buildTimelineSeriesData sorts chronologically, formats all-time hours, and exposes milestone reassessment state', () => {
  const series = buildTimelineSeriesData(sampleTimeline());
  assert.deepEqual(
    series.points.map((pt) => pt.id),
    ['pt-1', 'pt-2', 'pt-3'],
  );
  assert.equal(series.hasEnoughPoints, true);
  assert.equal(series.reassessmentBanner.show, true);
  assert.equal(series.reassessmentBanner.lessonsSince, 10);
  assert.equal(series.reassessmentBanner.cadence, 8);
  assert.equal(formatStudyHoursVi(24.5), '24,5 giờ');
  assert.equal(formatStudyHoursVi(0), '0 giờ');
  assert.equal(formatTimelineSourceLabel('pce_stage5'), 'Đánh giá chặng học');
  assert.equal(formatTimelineSourceLabel('placement'), 'Đầu vào');
});

test('ProgressTimelineChart renders SVG 4-skill timeline, cumulative hours/lessons, and reassessment banner', () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ProgressTimelineChart, {
        timeline: sampleTimeline(),
        enrollmentId: ENROLLMENT_ID,
        role: 'teacher',
      }),
    ),
  );
  assert.match(html, /<svg/);
  assert.match(html, /24,5 giờ/);
  assert.match(html, /18 buổi/);
  assert.match(html, /Đánh giá định kỳ sau 8 buổi học/);
  assert.match(html, /\/teacher\/danh-gia\?ho-so=/);
  assert.match(html, /Nghe/);
  assert.match(html, /Nói/);
  assert.match(html, /Đọc/);
  assert.match(html, /Viết/);

  const noDueHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ProgressTimelineChart, {
        timeline: sampleTimeline({ reassessment_due: false }),
        enrollmentId: ENROLLMENT_ID,
        role: 'student',
      }),
    ),
  );
  assert.doesNotMatch(noDueHtml, /data-testid="milestone-reassessment-banner"/);
});

test('LearnerProgressView renders full charts and teacher links when role is teacher', () => {
  const rubric = DEFAULT_NUMERIC_SCALE_RUBRIC;
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(LearnerProgressView, {
        role: 'teacher',
        enrollment: sampleEnrollment(),
        progress: {
          enrollment_id: ENROLLMENT_ID,
          rubric_version: 'internal-v1',
          comparison_available: true,
          baseline: {
            id: 'a-1',
            assessed_at: '2026-10-01T10:00:00.000Z',
            scores: [
              { skill: 'listening', score: 55, rationale: 'Nghe ý chính khá tốt.' },
              { skill: 'speaking', score: 48, rationale: 'Cần tăng phản xạ.' },
              { skill: 'reading', score: 56, rationale: 'Đọc hiểu cơ bản ổn.' },
              { skill: 'writing', score: 49, rationale: 'Cần cải thiện cấu trúc câu.' },
            ],
          },
          latest: {
            id: 'a-2',
            assessed_at: '2026-11-20T10:00:00.000Z',
            scores: [
              { skill: 'listening', score: 70, rationale: 'Nắm chi tiết tốt hơn.' },
              { skill: 'speaking', score: 64, rationale: 'Trôi chảy rõ rệt.' },
              { skill: 'reading', score: 72, rationale: 'Đọc nhanh và chính xác.' },
              { skill: 'writing', score: 66, rationale: 'Mạch lạc hơn.' },
            ],
          },
          skills: [
            { skill: 'listening', baseline: 55, latest: 70, delta: 15 },
            { skill: 'speaking', baseline: 48, latest: 64, delta: 16 },
            { skill: 'reading', baseline: 56, latest: 72, delta: 16 },
            { skill: 'writing', baseline: 49, latest: 66, delta: 17 },
          ],
          lessons: { completed: 18, no_show: 0, cancelled: 1, rescheduled: 1, scheduled: 2 },
          assignments: { assigned: 10, submitted: 9, reviewed: 8 },
        },
        rubric,
        availableRubrics: [rubric],
        assessments: [],
        timeline: sampleTimeline(),
        onSelectRubric: () => undefined,
      }),
    ),
  );
  assert.match(html, /\/teacher\/danh-gia\?ho-so=/);
  assert.match(html, /\/teacher\/hoc-vien\?ho-so=/);
  assert.doesNotMatch(html, /\/student\/nang-luc/);
  assert.match(html, /24,5 giờ/);
  assert.match(html, /Điểm theo kỹ năng/);
});

test('TeacherStudentInsightsContent renders all 5 mentor-scoped insight tabs cleanly', () => {
  const placement: PlacementAssessmentOutput = {
    mode: 'deep',
    onboarding_step: 'completed',
    onboarding_version: 2,
    blueprint: 'deep-placement-v1',
    ai_assessment_available: true,
    speaking_mode: 'live',
    listening: null,
    deep_exam: null,
    ai_exam: null,
    speaking_prompt: 'Talk about your daily routine.',
    session: {
      version: 2,
      evidence_revision: 1,
      listening_answers: {},
      listening_result: null,
      responses: {},
      flagged_questions: [],
      diagnostic_result: {
        bank_version: 'deep-v1',
        total_correct: 28,
        total_questions: 40,
        total_percent: 70,
        listening_correct: 14,
        listening_total: 20,
        reading_correct: 14,
        reading_total: 20,
        indicative_band: 'B1',
        evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
        elapsed_seconds: 1200,
        part_breakdown: [
          { part: 1, skill: 'listening', label: 'Mô tả tranh', correct: 5, total: 6, percent: 83 },
        ],
        cefr_breakdown: [{ band: 'B1', correct: 10, total: 14, percent: 71 }],
        strengths: [1],
        priority_gaps: [5],
      },
      writing_draft: '',
      writing_drafts: { task1: '', task2: '' },
      ai_evaluation: null,
      started_at: '2026-10-01T08:00:00.000Z',
      submitted_at: '2026-10-01T08:25:00.000Z',
      consent: true,
      consent_matches_mode: true,
      speaking_status: 'scored',
      speaking_result: {
        source: 'ai',
        rubric_version: 'quick-speaking-v1',
        criteria: {
          task: 'observed',
          organization: 'observed',
          intelligibility: 'needs_practice',
        },
      },
      can_upload: false,
    },
  };

  const pceValidation = {
    passed: true,
    validated_at: '2026-10-02T08:00:00.000Z',
    axes: {
      difficulty: { passed: true, score: 95, issues: [], notes: [] },
      accuracy: { passed: true, score: 96, issues: [], notes: [] },
      copyright: { passed: true, score: 100, issues: [], notes: [] },
      rubric: { passed: true, score: 94, issues: [], notes: [] },
    },
    issues: [],
  };

  const pceRoadmap: PceRoadmapResponse = {
    framework: {
      id: 'fw-1',
      student_id: STUDENT_ID,
      enrollment_id: ENROLLMENT_ID,
      entry_cefr: 'A2',
      target_cefr: 'B2',
      assessment_mode: 'full',
      status: 'active',
      provenance: 'ai_live',
      learner_profile: {},
      roadmap: { title: 'Lộ trình IELTS A2-B2', total_weeks: 12 },
      validation_report: pceValidation,
      approved_by: MENTOR_ID,
      approved_at: '2026-10-02T08:30:00.000Z',
      version: 1,
      created_at: '2026-10-02T08:00:00.000Z',
      updated_at: '2026-10-02T08:00:00.000Z',
    },
    modules: [
      {
        id: 'mod-1',
        framework_id: 'fw-1',
        module_index: 1,
        title: 'Nền tảng giao tiếp công việc',
        target_cefr: 'B1',
        status: 'approved',
        learning_objectives: ['Trình bày quy trình làm việc rõ ràng'],
        topics: ['Workplace', 'Meetings'],
        synced_plan_id: null,
        approved_by: MENTOR_ID,
        approved_at: '2026-10-02T08:30:00.000Z',
        lessons: [],
        version: 1,
        created_at: '2026-10-02T08:00:00.000Z',
        updated_at: '2026-10-02T08:00:00.000Z',
      },
    ],
    packages: [],
    notice: null,
  };

  const competency: PceStudentCompetencyReportResponse = {
    framework_id: 'fw-1',
    enrollment_id: ENROLLMENT_ID,
    entry_cefr: 'A2',
    target_cefr: 'B2',
    evaluations: [],
    active_evaluation: null,
    competency_report: {
      id: 'pkg-6',
      student_id: STUDENT_ID,
      enrollment_id: ENROLLMENT_ID,
      framework_id: 'fw-1',
      module_id: null,
      lesson_id: null,
      stage: 'stage_6_final_report',
      package_type: 'competency_report',
      title: 'Báo cáo năng lực cuối khóa',
      review_status: 'approved',
      reviewed_by: MENTOR_ID,
      review_note: null,
      reviewed_at: '2026-12-01T11:00:00.000Z',
      provenance: 'hybrid',
      validation_report: pceValidation,
      content: {
        summary: 'Học viên tăng đều 4 kỹ năng sau 12 tuần.',
        entry_cefr: 'A2',
        exit_cefr: 'B1',
        cefr_gain_steps: 1,
        entry_skill_scores: { listening: 48, speaking: 45, reading: 50, writing: 44 },
        exit_skill_scores: { listening: 72, speaking: 68, reading: 74, writing: 66 },
        skill_deltas: {
          listening: { entry: 48, exit: 72, delta: 24 },
          speaking: { entry: 45, exit: 68, delta: 23 },
          reading: { entry: 50, exit: 74, delta: 24 },
          writing: { entry: 44, exit: 66, delta: 22 },
        },
        completed_modules_count: 3,
        total_lessons_completed: 18,
        key_achievements: ['Phản xạ nói tự nhiên hơn'],
        remaining_focus: ['Mở rộng từ vựng học thuật'],
      },
      items: [],
      version: 1,
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-01T11:00:00.000Z',
    },
    continuation_framework_id: null,
  };

  const studySummary: StudySummaryOutput = {
    enrollment_id: ENROLLMENT_ID,
    timezone: 'Asia/Ho_Chi_Minh',
    as_of_date: '2026-12-09',
    streak: {
      current_streak_days: 7,
      longest_streak_days: 14,
      studied_today: true,
      last_activity_date: '2026-12-09',
    },
    weekly_goal: {
      week_start_date: '2026-12-07',
      week_end_date: '2026-12-13',
      target_days: 4,
      active_days: 3,
      remaining_days: 1,
      goal_met: false,
      days: [
        {
          date: '2026-12-09',
          is_today: true,
          is_future: false,
          active: true,
          activity_count: 3,
        },
      ],
    },
    activity_heatmap: [{ date: '2026-12-09', activity_count: 3 }],
    roadmap: {
      phase: 'active_plan',
      plan_id: null,
      plan_revision: null,
      plan_goal: 'Đạt B2 trong 12 tuần',
      completion_percent: 65,
      completed_goals: 13,
      total_goals: 20,
      overdue_goals: 0,
      focus_goal: null,
      reassessment_due: false,
    },
    daily_plan: {
      estimated_total_minutes: 25,
      completed_steps: 2,
      total_steps: 3,
      steps: [],
    },
    vocab_deck: {
      due_count: 5,
      active_count: 42,
      mastered_count: 19,
      learner_saved_count: 12,
      reviewed_today_count: 8,
    },
    skill_progress: [],
    total_study_minutes: 1470,
    total_lessons_completed: 18,
    all_time_active_days: 42,
  };

  const conversations: ConversationListOutput = {
    items: [
      {
        id: 'conv-1',
        enrollment_id: ENROLLMENT_ID,
        student_id: STUDENT_ID,
        scenario_kind: 'workplace',
        topic_title: 'Báo cáo tiến độ dự án quý 4',
        persona_name: 'David (Engineering Manager)',
        difficulty_band: 'core',
        target_phrases: ['ahead of schedule'],
        status: 'completed',
        turn_count: 10,
        student_turn_count: 5,
        max_student_turns: 6,
        summary_payload: {
          estimated_score: 76,
          scale_max: 100,
          unit_label: '/100',
          cefr_level: 'B1',
          overall_comment_vi: 'Trình bày rõ ý, cần chú ý thì quá khứ đơn.',
          strengths: ['Cấu trúc mở đầu tự nhiên'],
          errors: [
            {
              category: 'grammar',
              learner_expression: 'Yesterday we finish the module',
              corrected_expression: 'Yesterday we finished the module',
              explanation: 'Dùng quá khứ đơn với mốc Yesterday.',
            },
          ],
          takeaways: ['ahead of schedule'],
          next_focus_vi: 'Ôn chia động từ quá khứ đơn trong ngữ cảnh họp.',
          created_review_cards_count: 2,
        },
        provider_name: 'gemini_rest',
        model_name: 'gemini-2.5-flash',
        version: 1,
        created_at: '2026-12-08T10:00:00.000Z',
        completed_at: '2026-12-08T10:15:00.000Z',
        turns: [],
      },
    ],
    next_cursor: null,
  };

  const tabPlacementHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherStudentInsightsContent, {
        activeTab: 'placement',
        onSelectTab: () => undefined,
        placement,
        pceRoadmap,
        competency,
        studySummary,
        conversations,
      }),
    ),
  );
  assert.match(tabPlacementHtml, /70%/);
  assert.match(tabPlacementHtml, /B1/);

  const tabPceHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherStudentInsightsContent, {
        activeTab: 'pce_roadmap',
        onSelectTab: () => undefined,
        placement,
        pceRoadmap,
        competency,
        studySummary,
        conversations,
      }),
    ),
  );
  assert.match(tabPceHtml, /Nền tảng giao tiếp công việc/);
  assert.match(tabPceHtml, /A2/);
  assert.match(tabPceHtml, /B2/);

  const tabReportHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherStudentInsightsContent, {
        activeTab: 'competency_report',
        onSelectTab: () => undefined,
        placement,
        pceRoadmap,
        competency,
        studySummary,
        conversations,
      }),
    ),
  );
  assert.match(tabReportHtml, /Báo cáo năng lực cuối khóa/);
  assert.match(tabReportHtml, /Phản xạ nói tự nhiên hơn/);

  const tabStudyHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherStudentInsightsContent, {
        activeTab: 'study_summary',
        onSelectTab: () => undefined,
        placement,
        pceRoadmap,
        competency,
        studySummary,
        conversations,
      }),
    ),
  );
  assert.match(tabStudyHtml, /7 ngày/);
  assert.match(tabStudyHtml, /14 ngày/);
  assert.match(tabStudyHtml, /teacher-study-heatmap/);

  const tabConvHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherStudentInsightsContent, {
        activeTab: 'conversations',
        onSelectTab: () => undefined,
        placement,
        pceRoadmap,
        competency,
        studySummary,
        conversations,
      }),
    ),
  );
  assert.match(tabConvHtml, /Báo cáo tiến độ dự án quý 4/);
  assert.match(tabConvHtml, /Yesterday we finished the module/);
});

test('formatRosterProgressMeta formats Wave 1 roster metrics accurately and omits unset fields', () => {
  const item: TeacherRosterItem = {
    enrollment_id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    student_name: 'Trần Quốc Bảo',
    mentor_id: MENTOR_ID,
    course_id: 'c-1',
    course_title: 'IELTS 1-1',
    package_units: 20,
    onboarding_policy: 'diagnostic_required',
    onboarding_status: 'ready',
    status: 'active',
    version: 1,
    available_lesson_units: 10,
    booked_lesson_units: 2,
    completed_lessons_count: 8,
    last_completed_lesson_at: '2026-12-08T10:00:00.000Z',
    next_scheduled_lesson_at: '2026-12-12T10:00:00.000Z',
    days_since_last_lesson: 1,
    overdue_assignments_count: 0,
    pending_grading_count: 1,
    reassessment_due: false,
    risk_flags: [],
    cefr_level: 'B1',
    placement_score: 74,
    streak_days: 6,
    total_study_hours: 15.5,
    last_activity_at: '2026-12-09T09:00:00.000Z',
    created_at: '2026-10-01T00:00:00.000Z',
  };

  const meta = formatRosterProgressMeta(item);
  assert.equal(meta.cefrLabel, 'CEFR B1');
  assert.equal(meta.placementLabel, 'Đầu vào 74/100');
  assert.equal(meta.streakLabel, 'Chuỗi 6 ngày');
  assert.equal(meta.studyHoursLabel, '15,5 giờ học');
  assert.ok(meta.lastActivityLabel && meta.lastActivityLabel.length > 0);

  const emptyMeta = formatRosterProgressMeta({
    ...item,
    cefr_level: null,
    placement_score: null,
    streak_days: 0,
    total_study_hours: 0,
    last_activity_at: null,
  });
  assert.equal(emptyMeta.cefrLabel, null);
  assert.equal(emptyMeta.placementLabel, null);
  assert.equal(emptyMeta.streakLabel, null);
  assert.equal(emptyMeta.studyHoursLabel, '0 giờ học');
  assert.equal(emptyMeta.lastActivityLabel, null);
});

test('Teacher shell navigation exposes /teacher/de-thi and /teacher/de-thi/tao-de in overflow and Ctrl+K quick entries', () => {
  assert.equal(isTeacherSecondaryNavPath('/teacher/de-thi'), true);
  assert.equal(isTeacherSecondaryNavPath('/teacher/de-thi/tao-de'), true);
  const allEntries = buildTeacherQuickEntries([], new Map(), 'đề thi');
  assert.ok(allEntries.some((entry) => entry.to === '/teacher/de-thi' && entry.label === 'Đề thi'));
  assert.ok(
    allEntries.some(
      (entry) => entry.to === '/teacher/de-thi/tao-de' && entry.label === 'Tạo đề thi',
    ),
  );
});

test('resolveRoadmapTabState preserves LearnerRoadmap access even when PCE framework is active (M-P1-21)', () => {
  const withPceOnPceTab = resolveRoadmapTabState(true, 'pce');
  assert.equal(withPceOnPceTab.showTabs, true);
  assert.equal(withPceOnPceTab.showPce, true);
  assert.equal(withPceOnPceTab.showLegacy, false);

  const withPceOnCourseTab = resolveRoadmapTabState(true, 'course');
  assert.equal(withPceOnCourseTab.showTabs, true);
  assert.equal(withPceOnCourseTab.showPce, false);
  assert.equal(withPceOnCourseTab.showLegacy, true);

  const withoutPce = resolveRoadmapTabState(false, 'pce');
  assert.equal(withoutPce.showTabs, false);
  assert.equal(withoutPce.showLegacy, true);
});
