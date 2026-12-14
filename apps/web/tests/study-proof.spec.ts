import { expect, test } from '@playwright/test';
import type { Enrollment, Lesson, User } from '../src/api';

const uid = (part: number) => '00000000-0000-4000-8000-' + String(part).padStart(12, '0');
const CREATED_AT = '2026-10-01T00:00:00.000Z';
const STUDENT_ID = uid(1001);
const TEACHER_ID = uid(1002);
const ENROLLMENT_ID = uid(1003);
const COURSE_ID = uid(1004);
const LESSON_ID = uid(1005);
const ASSIGNMENT_ID = uid(1006);
const SESSION_ID = uid(1007);
const CONVERSATION_ID = uid(1008);
const CARD_ID = uid(1009);
const EXAM_ATTEMPT_ID = uid(1010);
const PCE_EVAL_ID = uid(1011);

const studentUser: User = {
  id: STUDENT_ID,
  display_name: 'Nguyễn Minh Anh',
  email: 'minhanh@example.invalid',
  status: 'active',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  must_change_password: false,
  version: 1,
  created_at: CREATED_AT,
};

const teacherUser: User = {
  id: TEACHER_ID,
  display_name: 'Trần Thu Lan',
  email: 'thulan@example.invalid',
  status: 'active',
  roles: ['teacher'],
  permissions: [],
  admin_roles: [],
  must_change_password: false,
  version: 1,
  created_at: CREATED_AT,
};

const enrollment: Enrollment = {
  id: ENROLLMENT_ID,
  student_id: STUDENT_ID,
  mentor_id: TEACHER_ID,
  course_id: COURSE_ID,
  course_title_snapshot: 'IELTS Giao tiếp 1–1',
  student_display_name: studentUser.display_name,
  mentor_display_name: teacherUser.display_name,
  package_units_snapshot: 12,
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'ready',
  status: 'active',
  version: 1,
  created_at: CREATED_AT,
};

const completedLesson: Lesson = {
  id: LESSON_ID,
  enrollment_id: ENROLLMENT_ID,
  student_id: STUDENT_ID,
  teacher_id: TEACHER_ID,
  availability_id: uid(1020),
  starts_at: '2026-11-24T02:00:00.000Z',
  ends_at: '2026-11-24T03:00:00.000Z',
  duration_minutes: 60,
  status: 'completed',
  lesson_kind: 'regular',
  meeting_url: null,
  cancellation_policy: null,
  cancellation_reason: null,
  cancelled_at: null,
  ended_at: '2026-11-24T03:00:00.000Z',
  version: 2,
  created_at: CREATED_AT,
  rescheduled_from_id: null,
  reschedule_count: 0,
  series_id: null,
  teacher_display_name: teacherUser.display_name,
  student_display_name: studentUser.display_name,
  course_title_snapshot: enrollment.course_title_snapshot,
  has_notes: true,
  has_feedback: false,
};

const sampleStudyActivities = [
  {
    id: uid(2001),
    kind: 'lesson',
    entity_id: LESSON_ID,
    occurred_at: '2026-11-24T03:00:00.000Z',
    title: 'Buổi học 1–1 với Trần Thu Lan',
    skill: null,
    result_label: '60 phút · Có nhận xét',
    score: null,
    score_max: null,
    unit_label: null,
    status: 'completed',
  },
  {
    id: uid(2002),
    kind: 'ai_practice',
    entity_id: SESSION_ID,
    occurred_at: '2026-11-24T04:15:00.000Z',
    title: 'Đọc hiểu chủ đề Năng lượng xanh',
    skill: 'reading',
    result_label: 'Band 6,5/9',
    score: 6.5,
    score_max: 9,
    unit_label: 'band',
    status: 'succeeded',
  },
  {
    id: uid(2003),
    kind: 'ai_conversation',
    entity_id: CONVERSATION_ID,
    occurred_at: '2026-11-24T05:00:00.000Z',
    title: 'Họp cập nhật tiến độ dự án',
    skill: 'speaking',
    result_label: 'Band 7 · B2 · 6 lượt thoại',
    score: 7,
    score_max: null,
    unit_label: 'band',
    status: 'completed',
  },
  {
    id: uid(2004),
    kind: 'review_log',
    entity_id: CARD_ID,
    occurred_at: '2026-11-24T06:20:00.000Z',
    title: 'mitigate environmental impact',
    skill: 'reading',
    result_label: 'Nhớ tốt',
    score: null,
    score_max: null,
    unit_label: null,
    status: 'good',
  },
  {
    id: uid(2005),
    kind: 'exam',
    entity_id: EXAM_ATTEMPT_ID,
    occurred_at: '2026-11-24T07:30:00.000Z',
    title: 'IELTS Mini Mock Test · Đọc & Viết',
    skill: null,
    result_label: '80% (8/10)',
    score: 80,
    score_max: 100,
    unit_label: '%',
    status: 'graded',
  },
  {
    id: uid(2006),
    kind: 'pce_evaluation',
    entity_id: PCE_EVAL_ID,
    occurred_at: '2026-11-24T08:10:00.000Z',
    title: 'Chặng 1: Nền tảng giao tiếp công việc',
    skill: null,
    result_label: '78/100 · Đạt B2 · Đạt yêu cầu chặng',
    score: 78,
    score_max: 100,
    unit_label: 'điểm',
    status: 'graded',
  },
  {
    id: uid(2007),
    kind: 'assignment',
    entity_id: ASSIGNMENT_ID,
    occurred_at: '2026-11-24T09:00:00.000Z',
    title: 'Viết đoạn văn về làm việc từ xa',
    skill: 'writing',
    result_label: 'Đã chấm · 86/100',
    score: 86,
    score_max: 100,
    unit_label: 'điểm',
    status: 'reviewed',
  },
] as const;

const sampleCountsByKind = {
  lesson: 1,
  assignment: 1,
  ai_practice: 1,
  review_log: 1,
  exam: 1,
  ai_conversation: 1,
  pce_evaluation: 1,
  assessment: 0,
  learning_plan: 0,
  goal_evidence: 0,
};

test('A1: Student and teacher lesson detail pages display real attendance log and read-only post-lesson scratchpad cleanly across viewports', async ({
  page,
}) => {
  let currentUser: User = studentUser;

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (path === '/auth/me') return route.fulfill({ json: currentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-a1' } });
    if (path === '/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/chat/unread-count') {
      return route.fulfill({ json: { unread_chat_count: 0, unread_threads_count: 0 } });
    }
    if (path === '/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/enrollments/${ENROLLMENT_ID}`) return route.fulfill({ json: enrollment });
    if (path === `/enrollments/${ENROLLMENT_ID}/credit-ledger`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 7, reserved: 0, consumed: 5 } },
      });
    }
    if (path === '/teachers') {
      return route.fulfill({ json: { items: [teacherUser], next_cursor: null } });
    }
    if (path === `/students/${STUDENT_ID}`) return route.fulfill({ json: studentUser });
    if (path === '/lessons') {
      return route.fulfill({ json: { items: [completedLesson], next_cursor: null } });
    }
    if (path === `/lessons/${LESSON_ID}`) return route.fulfill({ json: completedLesson });
    if (path === `/lessons/${LESSON_ID}/attendance-log`) {
      return route.fulfill({
        json: {
          lesson_id: LESSON_ID,
          session: {
            provider: 'webrtc_p2p',
            room_name: `fd-lesson-${LESSON_ID}`,
            recording_status: 'none',
            duration_seconds: 3180,
          },
          summary: {
            teacher: {
              first_joined_at: '2026-11-24T02:00:00.000Z',
              last_left_at: '2026-11-24T02:55:00.000Z',
              total_present_seconds: 3300,
            },
            student: {
              first_joined_at: '2026-11-24T02:02:00.000Z',
              last_left_at: '2026-11-24T02:55:00.000Z',
              total_present_seconds: 3180,
            },
          },
          events: [
            {
              id: uid(3001),
              user_id: TEACHER_ID,
              role: 'teacher',
              event_type: 'joined',
              occurred_at: '2026-11-24T02:00:00.000Z',
            },
            {
              id: uid(3002),
              user_id: STUDENT_ID,
              role: 'student',
              event_type: 'joined',
              occurred_at: '2026-11-24T02:02:00.000Z',
            },
            {
              id: uid(3003),
              user_id: STUDENT_ID,
              role: 'student',
              event_type: 'left',
              occurred_at: '2026-11-24T02:55:00.000Z',
            },
          ],
        },
      });
    }
    if (path === `/lessons/${LESSON_ID}/classroom/scratchpad`) {
      return route.fulfill({
        json: {
          lesson_id: LESSON_ID,
          shared_notes: 'Thực hành phát âm đuôi -ed và cấu trúc câu điều kiện loại 2.',
          vocab_items: [
            {
              term: 'circle back',
              meaning: 'quay lại trao đổi sau',
              example: 'Let us circle back to the timeline tomorrow.',
            },
          ],
          version: 3,
          updated_by: TEACHER_ID,
          updated_at: '2026-11-24T02:50:00.000Z',
        },
      });
    }
    if (path === `/lessons/${LESSON_ID}/notes`) {
      return route.fulfill({
        json: {
          lesson_id: LESSON_ID,
          teacher_id: TEACHER_ID,
          summary: 'Học viên phản xạ tốt trong phần thảo luận công việc.',
          strengths: 'Ngữ điệu tự nhiên',
          improvements: 'Lưu ý chia động từ quá khứ',
          error_items: [],
          takeaways: [],
          version: 1,
          updated_at: '2026-11-24T03:05:00.000Z',
        },
      });
    }
    if (path === `/lessons/${LESSON_ID}/recording`) {
      return route.fulfill({
        json: {
          lesson_id: LESSON_ID,
          provider: 'webrtc_p2p',
          recording_status: 'none',
          duration_seconds: null,
          stream_url: null,
        },
      });
    }
    if (path === `/lessons/${LESSON_ID}/agenda`) {
      return route.fulfill({
        json: {
          lesson_id: LESSON_ID,
          focus_prompt: 'Luyện nói theo tình huống công sở',
          warmup_tasks: '',
          student_questions: '',
          can_edit_focus: false,
          can_edit_questions: false,
          version: 1,
          updated_at: '2026-11-24T01:00:00.000Z',
        },
      });
    }
    if (path === `/lessons/${LESSON_ID}/learning-goals`) {
      return route.fulfill({
        json: { items: [], available_items: [], can_edit: false, source: null },
      });
    }
    if (path === `/lessons/${LESSON_ID}/attachments`) {
      return route.fulfill({ json: { items: [], max_attachments: 5, storage_enabled: false } });
    }
    if (path === `/lessons/${LESSON_ID}/feedback`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Student lesson detail proves attendance + read-only scratchpad
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/lich-hoc/${LESSON_ID}?ho-so=${ENROLLMENT_ID}`);

  const studentLog = page.getByTestId('lesson-attendance-log');
  await expect(studentLog).toBeVisible();
  await expect(studentLog).toContainText('55 phút');
  await expect(studentLog).toContainText('53 phút');
  await expect(studentLog).toContainText('Các mốc vào / rời phòng (3)');

  const studentPad = page.getByTestId('lesson-scratchpad-archive');
  await expect(studentPad).toBeVisible();
  await expect(studentPad).toContainText('Bảng ghi chú chung trong buổi học');
  await expect(studentPad).toContainText(
    'Thực hành phát âm đuôi -ed và cấu trúc câu điều kiện loại 2.',
  );
  await expect(studentPad).toContainText('circle back');
  await expect(studentPad).toContainText('quay lại trao đổi sau');
  // Strictly read-only: no editable textarea or save button
  await expect(studentPad.locator('textarea')).toHaveCount(0);
  await expect(studentPad.getByRole('button', { name: /Lưu bảng chung/ })).toHaveCount(0);

  // Mobile 390px and 320px overflow check on student lesson detail
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
  }

  // 2. Teacher lesson detail also renders attendance log + read-only post-lesson scratchpad
  currentUser = teacherUser;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/teacher/buoi-hoc/${LESSON_ID}`);

  await expect(page.getByTestId('lesson-attendance-log')).toBeVisible();
  const teacherPad = page.getByTestId('lesson-scratchpad-archive');
  await expect(teacherPad).toBeVisible();
  await expect(teacherPad).toContainText('circle back');
  await expect(teacherPad.locator('textarea')).toHaveCount(0);
});

test('A2: 36-week activity heatmap day drilldown shows concrete itemized activities on student dashboard and teacher student insights', async ({
  page,
}) => {
  let currentUser: User = studentUser;
  const requestedActivityDates: string[] = [];

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (path === '/auth/me') return route.fulfill({ json: currentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-a2' } });
    if (path === '/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/chat/unread-count') {
      return route.fulfill({ json: { unread_chat_count: 0, unread_threads_count: 0 } });
    }
    if (path === '/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/enrollments/${ENROLLMENT_ID}`) return route.fulfill({ json: enrollment });
    if (path === `/enrollments/${ENROLLMENT_ID}/credit-ledger`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 8, reserved: 0, consumed: 4 } },
      });
    }
    if (path === `/enrollments/${ENROLLMENT_ID}/learning-plans`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === `/enrollments/${ENROLLMENT_ID}/assessments`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === `/enrollments/${ENROLLMENT_ID}/progress`) {
      return route.fulfill({
        json: {
          enrollment_id: ENROLLMENT_ID,
          rubric_version: 'internal-v1',
          baseline: null,
          latest: null,
          comparison_available: false,
          skills: [],
          lessons: { completed: 4, no_show: 0, cancelled: 0, scheduled: 0 },
          assignments: { assigned: 1, submitted: 1, reviewed: 1 },
        },
      });
    }
    if (path === `/enrollments/${ENROLLMENT_ID}/placement-assessment`) {
      return route.fulfill({ json: { mode: 'legacy_quick', session: null } });
    }
    if (path === '/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          enrollment_id: ENROLLMENT_ID,
          ai_enabled: true,
          ai_consent_allowed: true,
          ai_consent_version: 1,
          execution_mode: 'live',
          audio_mode: 'browser_only',
          supported_audio_mimes: ['audio/webm'],
          onboarding_status: 'ready',
          practice_access: 'full',
          resolved_rubric: {
            version: 'internal-v1',
            program: 'legacy_internal',
            title: 'Thang điểm nội bộ',
            scale_min: 0,
            scale_max: 100,
            step: 1,
            unit_label: 'điểm',
            aggregation_rule: 'direct_skill',
            review_status: 'approved',
          },
          weakest_skills: [],
          due_review_count: 2,
          daily_limit: 10,
          daily_used: 1,
          recommendations: [],
        },
      });
    }
    if (path === '/ai-practice/study-summary') {
      return route.fulfill({
        json: {
          enrollment_id: ENROLLMENT_ID,
          as_of_date: '2026-11-24',
          timezone: 'Asia/Ho_Chi_Minh',
          streak: {
            current_streak_days: 5,
            longest_streak_days: 7,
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
              {
                date: '2026-11-23',
                is_today: false,
                is_future: false,
                active: true,
                activity_count: 1,
              },
              {
                date: '2026-11-24',
                is_today: true,
                is_future: false,
                active: true,
                activity_count: 7,
              },
            ],
          },
          roadmap: {
            phase: 'active_plan',
            plan_id: null,
            plan_revision: null,
            plan_goal: null,
            completion_percent: 40,
            completed_goals: 2,
            total_goals: 5,
            overdue_goals: 0,
            focus_goal: null,
            reassessment_due: false,
          },
          daily_plan: {
            estimated_total_minutes: 15,
            completed_steps: 1,
            total_steps: 2,
            steps: [],
          },
          vocab_deck: {
            due_count: 2,
            active_count: 10,
            mastered_count: 4,
            learner_saved_count: 3,
            reviewed_today_count: 1,
          },
          skill_progress: [],
          activity_heatmap: [
            { date: '2026-11-23', activity_count: 1 },
            { date: '2026-11-24', activity_count: 7 },
          ],
          total_study_minutes: 240,
          total_lessons_completed: 4,
          all_time_active_days: 12,
        },
      });
    }
    if (path === '/ai-practice/study-activities') {
      const requestedDate = url.searchParams.get('date') ?? '';
      requestedActivityDates.push(requestedDate);
      return route.fulfill({
        json: {
          enrollment_id: ENROLLMENT_ID,
          date: requestedDate || null,
          from: '2026-11-23T17:00:00.000Z',
          to: '2026-11-24T17:00:00.000Z',
          total_count: sampleStudyActivities.length,
          counts_by_kind: sampleCountsByKind,
          items: sampleStudyActivities,
        },
      });
    }
    if (path === '/ai-practice/conversations') {
      return route.fulfill({
        json: {
          items: [
            {
              id: CONVERSATION_ID,
              enrollment_id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              scenario_kind: 'workplace',
              topic_title: 'Họp cập nhật tiến độ dự án',
              persona_name: 'Alex',
              difficulty_band: 'core',
              target_phrases: [],
              status: 'completed',
              turn_count: 6,
              student_turn_count: 3,
              max_student_turns: 6,
              summary_payload: null,
              version: 2,
              created_at: '2026-11-24T05:00:00.000Z',
              completed_at: '2026-11-24T05:10:00.000Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/students/${STUDENT_ID}`) {
      return route.fulfill({
        json: {
          user_id: STUDENT_ID,
          display_name: studentUser.display_name,
          contact: null,
          target_description: 'IELTS 6.5',
          timezone: 'Asia/Ho_Chi_Minh',
          weekly_study_goal_days: 4,
          version: 1,
        },
      });
    }
    if (path === '/teachers') {
      return route.fulfill({ json: { items: [teacherUser], next_cursor: null } });
    }
    if (path === '/scheduling/limits') {
      return route.fulfill({
        json: { min_availability_ms: 3_600_000, max_range_ms: 2_592_000_000 },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Student dashboard heatmap drilldown
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student?ho-so=${ENROLLMENT_ID}`);

  const heatmap = page.getByTestId('learner-activity-heatmap');
  await expect(heatmap).toBeVisible();
  const kpiCard = page.locator('[aria-label="Số buổi học"]');
  const kpiBoxBefore = await kpiCard.boundingBox();
  expect(kpiBoxBefore).not.toBeNull();

  const activeCell = heatmap.locator('[role="gridcell"][data-heatmap-date="2026-11-24"]');
  await activeCell.click();

  const drilldown = page.getByTestId('heatmap-day-drilldown');
  await expect(drilldown).toBeVisible();
  await expect(drilldown).toContainText('7 hoạt động');
  await expect(drilldown).toContainText('Buổi học 1–1 với Trần Thu Lan');
  await expect(drilldown).toContainText('Đọc hiểu chủ đề Năng lượng xanh');
  await expect(drilldown).toContainText('Band 6,5/9');
  await expect(drilldown).toContainText('IELTS Mini Mock Test · Đọc & Viết');
  await expect(drilldown).toContainText('80% (8/10)');

  // Opening the heatmap day drilldown must NOT vertically stretch the 2x2 KPI bento cards
  const kpiBoxAfter = await kpiCard.boundingBox();
  if (!kpiBoxBefore || !kpiBoxAfter) {
    throw new Error('Expected KPI card bounding box before and after opening drilldown');
  }
  expect(Math.abs(kpiBoxAfter.height - kpiBoxBefore.height)).toBeLessThanOrEqual(2);
  await expect(drilldown.getByRole('link', { name: /Xem toàn bộ 7 hoạt động/ })).toHaveAttribute(
    'href',
    `/student/lich-su-hoc?ho-so=${ENROLLMENT_ID}&tu=2026-11-24&den=2026-11-24`,
  );
  // Zero technical acronyms on drilldown
  await expect(drilldown).not.toContainText(/\b(FSRS|PCE|IANA|PDPD)\b/i);
  expect(requestedActivityDates).toContain('2026-11-24');

  await drilldown.getByRole('button', { name: 'Đóng chi tiết ngày', exact: true }).click();
  await expect(drilldown).toHaveCount(0);

  // 2. Teacher Student Insights heatmap drilldown
  currentUser = teacherUser;
  await page.goto(`/teacher/hoc-vien?ho-so=${ENROLLMENT_ID}`);
  await page.getByRole('tab', { name: /Tự học & chuỗi ngày/ }).click();

  const teacherHeatmap = page.getByTestId('teacher-study-heatmap');
  await expect(teacherHeatmap).toBeVisible();
  // Verify WAI-ARIA roving tabindex: exactly 1 tabbable gridcell & arrow-key navigation reaches adjacent day
  await expect(teacherHeatmap.locator('[role="gridcell"][tabindex="0"]')).toHaveCount(1);
  const teacherTodayCell = teacherHeatmap.locator(
    '[role="gridcell"][data-heatmap-date="2026-11-24"]',
  );
  await teacherTodayCell.focus();
  await page.keyboard.press('ArrowUp');
  await expect(
    teacherHeatmap.locator('[role="gridcell"][data-heatmap-date="2026-11-23"]'),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(teacherTodayCell).toBeFocused();
  await page.keyboard.press('Enter');

  const teacherDrilldown = page.getByTestId('heatmap-day-drilldown');
  await expect(teacherDrilldown).toBeVisible();
  await expect(teacherDrilldown).toContainText('Họp cập nhật tiến độ dự án');
  await expect(teacherDrilldown).toContainText('Band 7 · B2 · 6 lượt thoại');
  await teacherDrilldown.getByRole('button', { name: /Xem hội thoại/ }).click();
  await expect(page.getByTestId('teacher-insight-conversations')).toBeVisible();
  await expect(page.getByTestId('teacher-insight-conversations')).toContainText(
    'Họp cập nhật tiến độ dự án',
  );
});

test('A3: Unified learning history timeline surfaces all 5 self-study sources on student /student/lich-su-hoc and teacher /teacher/hoc-vien/lich-su with clean filters and responsive touch targets', async ({
  page,
}) => {
  let currentUser: User = studentUser;
  const studentKindQueries: string[] = [];
  const teacherEntityFilters: string[] = [];

  const teacherHistoryEvents = [
    {
      id: uid(4001),
      actor_id: TEACHER_ID,
      actor_display_name: teacherUser.display_name,
      action: 'lesson.completed',
      entity_type: 'lesson',
      entity_id: LESSON_ID,
      safe_metadata: { attendance: 'attended' },
      created_at: '2026-11-24T09:00:00.000000Z',
    },
    {
      id: uid(4002),
      actor_id: STUDENT_ID,
      actor_display_name: studentUser.display_name,
      action: 'ai_practice.attempt_completed',
      entity_type: 'ai_practice',
      entity_id: SESSION_ID,
      safe_metadata: {
        title: 'Đọc hiểu chủ đề Năng lượng xanh',
        skill: 'reading',
        score_value: 6.5,
        score_max: 9,
        unit_label: 'band',
      },
      created_at: '2026-11-24T08:00:00.000000Z',
    },
    {
      id: uid(4003),
      actor_id: STUDENT_ID,
      actor_display_name: studentUser.display_name,
      action: 'ai_conversation.completed',
      entity_type: 'ai_conversation',
      entity_id: CONVERSATION_ID,
      safe_metadata: {
        title: 'Họp cập nhật tiến độ dự án',
        skill: 'speaking',
        turn_count: 6,
        achieved_cefr: 'B2',
      },
      created_at: '2026-11-24T07:00:00.000000Z',
    },
    {
      id: uid(4004),
      actor_id: STUDENT_ID,
      actor_display_name: studentUser.display_name,
      action: 'review_card.reviewed',
      entity_type: 'review_log',
      entity_id: CARD_ID,
      safe_metadata: {
        title: 'mitigate environmental impact',
        skill: 'reading',
        rating: 'good',
      },
      created_at: '2026-11-24T06:00:00.000000Z',
    },
    {
      id: uid(4005),
      actor_id: STUDENT_ID,
      actor_display_name: studentUser.display_name,
      action: 'exam_attempt.submitted',
      entity_type: 'exam',
      entity_id: EXAM_ATTEMPT_ID,
      safe_metadata: {
        title: 'IELTS Mini Mock Test · Đọc & Viết',
        score_percent: 80,
        score_value: 8,
        score_max: 10,
      },
      created_at: '2026-11-24T05:00:00.000000Z',
    },
    {
      id: uid(4006),
      actor_id: STUDENT_ID,
      actor_display_name: studentUser.display_name,
      action: 'pce_evaluation.recorded',
      entity_type: 'pce_evaluation',
      entity_id: PCE_EVAL_ID,
      safe_metadata: {
        title: 'Chặng 1: Nền tảng giao tiếp công việc',
        score_percent: 78,
        achieved_cefr: 'B2',
        mastery_decision: 'advance',
      },
      created_at: '2026-11-24T04:00:00.000000Z',
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (path === '/auth/me') return route.fulfill({ json: currentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-a3' } });
    if (path === '/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/chat/unread-count') {
      return route.fulfill({ json: { unread_chat_count: 0, unread_threads_count: 0 } });
    }
    if (path === '/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/enrollments/${ENROLLMENT_ID}`) return route.fulfill({ json: enrollment });
    if (path === `/students/${STUDENT_ID}`) return route.fulfill({ json: studentUser });
    if (path === '/lessons') {
      return route.fulfill({ json: { items: [completedLesson], next_cursor: null } });
    }
    if (path === '/ai-practice/study-activities') {
      const kind = url.searchParams.get('kind') ?? 'all';
      studentKindQueries.push(kind);
      const filtered =
        kind === 'all'
          ? sampleStudyActivities
          : sampleStudyActivities.filter((item) => item.kind === kind);
      return route.fulfill({
        json: {
          enrollment_id: ENROLLMENT_ID,
          date: null,
          from: '2026-11-01T17:00:00.000Z',
          to: '2026-11-30T17:00:00.000Z',
          total_count: filtered.length,
          counts_by_kind: sampleCountsByKind,
          items: filtered,
        },
      });
    }
    if (path === `/enrollments/${ENROLLMENT_ID}/learning-history`) {
      const entityType = url.searchParams.get('entity_type') ?? '';
      teacherEntityFilters.push(entityType);
      const filtered = entityType
        ? teacherHistoryEvents.filter((ev) => ev.entity_type === entityType)
        : teacherHistoryEvents;
      return route.fulfill({ json: { items: filtered, next_cursor: null } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Student unified learning timeline on /student/lich-su-hoc
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/lich-su-hoc?ho-so=${ENROLLMENT_ID}&tu=2026-11-01&den=2026-11-30`);

  const timeline = page.getByTestId('student-unified-activity-timeline');
  await expect(timeline).toBeVisible();
  await expect(timeline).toContainText('7 hoạt động');
  await expect(timeline).toContainText('Đọc hiểu chủ đề Năng lượng xanh');
  await expect(timeline).toContainText('Họp cập nhật tiến độ dự án');
  await expect(timeline).toContainText('mitigate environmental impact');
  await expect(timeline).toContainText('IELTS Mini Mock Test · Đọc & Viết');
  await expect(timeline).toContainText('Chặng 1: Nền tảng giao tiếp công việc');
  await expect(timeline).not.toContainText(/\b(FSRS|PCE|IANA|PDPD)\b/i);

  // Filter pill queries server with kind=exam
  await timeline.getByRole('button', { name: 'Bài kiểm tra (1)', exact: true }).click();
  await expect(timeline.locator('ol > li')).toHaveCount(1);
  await expect(timeline).toContainText('IELTS Mini Mock Test · Đọc & Viết');
  expect(studentKindQueries).toContain('exam');

  await timeline.getByRole('button', { name: 'Tất cả (7)', exact: true }).click();
  await expect(timeline.locator('ol > li')).toHaveCount(7);

  // Responsive overflow & >=44px touch targets at 1440px, 390px, and 320px
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    const smallControls = await timeline.evaluate((el) =>
      Array.from(el.querySelectorAll('button, a[href]'))
        .filter((ctrl) => {
          const r = ctrl.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((ctrl) => ctrl.textContent?.trim()),
    );
    expect(smallControls).toEqual([]);
  }

  // 2. Teacher unified learning history on /teacher/hoc-vien/lich-su
  currentUser = teacherUser;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/teacher/hoc-vien/lich-su?ho-so=${ENROLLMENT_ID}&tu=2026-11-01&den=2026-11-30`);

  await expect(page.getByRole('heading', { name: 'Nhật ký thay đổi', exact: true })).toBeVisible();
  await expect(page.locator('.history-events > li')).toHaveCount(6);
  await expect(page.locator('.history-events')).toContainText('Hoàn thành bài tự luyện AI');
  await expect(page.locator('.history-events')).toContainText('Hoàn thành hội thoại AI');
  await expect(page.locator('.history-events')).toContainText('Ôn thẻ ghi nhớ');
  await expect(page.locator('.history-events')).toContainText('Nộp bài kiểm tra');
  await expect(page.locator('.history-events')).toContainText('Ghi nhận đánh giá cuối chặng');

  // Only modal-backed item (lesson) has "Xem nội dung" button; self-study items never show broken modal buttons
  await expect(
    page.locator('.history-events').getByRole('button', { name: 'Xem nội dung', exact: true }),
  ).toHaveCount(1);

  // Filter dropdown includes the 5 self-study types
  await page.getByLabel('Nội dung', { exact: true }).selectOption('exam');
  await page.getByRole('button', { name: 'Xem lịch sử', exact: true }).click();
  await expect(page.locator('.history-events > li')).toHaveCount(1);
  await expect(page.locator('.history-events')).toContainText('IELTS Mini Mock Test · Đọc & Viết');
  expect(teacherEntityFilters).toContain('exam');
});
