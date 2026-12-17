import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { User } from '../src/api';

const NOW = '2026-12-14T10:00:00.000Z';
const studentId = '00000000-0000-4000-8000-000000007101';
const teacherId = '00000000-0000-4000-8000-000000007102';
const courseId = '00000000-0000-4000-8000-000000007103';
const enrollmentId = '00000000-0000-4000-8000-000000007104';
const frameworkId = '00000000-0000-4000-8000-000000007105';
const module1Id = '00000000-0000-4000-8000-000000007106';
const module2Id = '00000000-0000-4000-8000-000000007107';
const module3Id = '00000000-0000-4000-8000-000000007108';
const lesson1Id = '00000000-0000-4000-8000-000000007109';
const upcomingLessonId = '00000000-0000-4000-8000-000000007110';
const assignmentId = '00000000-0000-4000-8000-000000007111';

const studentUser: User = {
  id: studentId,
  display_name: 'Minh Học Viên',
  email: 'student-roadmap-hub@example.invalid',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: NOW,
};

const enrollmentRecord = {
  id: enrollmentId,
  student_id: studentId,
  mentor_id: teacherId,
  course_id: courseId,
  course_title_snapshot: 'Tiếng Anh Công Việc 1-1',
  package_units_snapshot: 12,
  agreed_price_vnd: 3600000,
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'ready',
  status: 'active',
  version: 1,
  created_at: NOW,
  student_display_name: 'Minh Học Viên',
  mentor_display_name: 'Cô Lan',
};

const PASSING_VALIDATION = {
  passed: true,
  validated_at: NOW,
  axes: {
    difficulty: { passed: true, score: 100, notes: ['CEFR B1 khớp mục tiêu'], issues: [] },
    accuracy: { passed: true, score: 100, notes: ['Đầy đủ cấu trúc'], issues: [] },
    copyright: { passed: true, score: 100, notes: ['Nguồn hợp lệ'], issues: [] },
    rubric: { passed: true, score: 100, notes: ['Tiêu chí rõ ràng'], issues: [] },
  },
  issues: [],
};

async function expectZeroHorizontalOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}

test('Populated Actionable Student Roadmap Hub: scoreboard, goal edit PATCH, radar modal, today actions & vocab, 1-1 card, 7-day strip, healed stages ribbon, weaknesses, progress timeline, dark mode, and mobile 390px', async ({
  page,
}) => {
  const futureStart = new Date(Date.now() + 26 * 3_600_000).toISOString();
  const futureEnd = new Date(Date.now() + 27 * 3_600_000).toISOString();
  const futureDue = new Date(Date.now() + 48 * 3_600_000).toISOString();

  let profileState = {
    user_id: studentId,
    display_name: 'Minh Học Viên',
    email: 'student-roadmap-hub@example.invalid',
    phone: null,
    target_description: 'Tiếng Anh general_english tự tin họp nhóm',
    cefr_target: 'B1' as 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | null,
    target_deadline: '2027-02-28',
    weekly_study_goal_days: 4,
    notes: null,
    timezone: 'Asia/Ho_Chi_Minh',
    version: 2,
  };
  let lastPatchBody: Record<string, unknown> | null = null;
  let lastPatchCsrf: string | undefined;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    }
    if (path === '/api/v1/student/first-conversation') {
      return route.fulfill({ json: { available: false } });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [enrollmentRecord], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: enrollmentRecord });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          totals: { available: 8, reserved: 1, consumed: 3, total: 12 },
          detailed_totals: {
            available: 8,
            lesson_reserved: 1,
            refund_held: 0,
            consumed: 3,
            refunded: 0,
            total: 12,
          },
          items: [],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/students/${studentId}` && req.method() === 'GET') {
      return route.fulfill({ json: profileState });
    }
    if (path === `/api/v1/students/${studentId}` && req.method() === 'PATCH') {
      lastPatchBody = req.postDataJSON() as Record<string, unknown>;
      lastPatchCsrf = req.headers()['x-csrf-token'];
      profileState = {
        ...profileState,
        ...(typeof lastPatchBody.target_description === 'string' && {
          target_description: lastPatchBody.target_description,
        }),
        ...(lastPatchBody.cefr_target !== undefined && {
          cefr_target: lastPatchBody.cefr_target as typeof profileState.cefr_target,
        }),
        ...(typeof lastPatchBody.weekly_study_goal_days === 'number' && {
          weekly_study_goal_days: lastPatchBody.weekly_study_goal_days,
        }),
        version: profileState.version + 1,
      };
      return route.fulfill({ json: profileState });
    }
    if (path === '/api/v1/scheduling/limits') {
      return route.fulfill({
        json: {
          max_range_ms: 14 * 86_400_000,
          min_availability_ms: 3_600_000,
          min_advance_booking_hours: 2,
          max_booking_days: 30,
          refund_notice_hours: 24,
          reschedule_notice_hours: 6,
          max_student_reschedules: 2,
          allowed_meeting_hosts: ['meet.google.com'],
        },
      });
    }
    if (path === '/api/v1/lessons') {
      return route.fulfill({
        json: {
          items: [
            {
              id: upcomingLessonId,
              enrollment_id: enrollmentId,
              student_id: studentId,
              teacher_id: teacherId,
              starts_at: futureStart,
              ends_at: futureEnd,
              status: 'scheduled',
              meeting_link: null,
              version: 1,
              created_at: NOW,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/assignments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: assignmentId,
              enrollment_id: enrollmentId,
              lesson_id: null,
              teacher_id: teacherId,
              student_id: studentId,
              title: 'Đọc hiểu email báo cáo tiến độ tuần',
              instructions: 'Tóm tắt 3 ý chính từ email dự án.',
              due_at: futureDue,
              action_due_at: futureDue,
              submission_state: 'not_submitted',
              version: 1,
              created_at: NOW,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/ai-practice/study-summary') {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          as_of_date: '2026-12-16',
          daily_plan: {
            completed_steps: 1,
            total_steps: 2,
            steps: [
              {
                step_id: 'step-vocab',
                kind: 'review_cards',
                status: 'completed',
                title: 'Ôn 10 thẻ từ vựng trọng tâm FSRS',
                detail: 'Hoàn thành bộ thẻ đến hạn FSRS hôm nay.',
                action_href: `/student/tu-luyen?ho-so=${enrollmentId}&muc=so-tu`,
              },
              {
                step_id: 'step-reading',
                kind: 'ai_practice',
                status: 'pending',
                title: 'Luyện đọc hiểu Part 7 trong 15 phút',
                detail: 'Tập trung nhận diện thông tin đối chiếu giữa hai email.',
                action_href: `/student/tu-luyen?ho-so=${enrollmentId}&ky-nang=reading`,
              },
            ],
          },
          vocab_deck: {
            due_count: 12,
            active_count: 28,
            mastered_count: 14,
          },
          streak: {
            current_streak_days: 4,
            longest_streak_days: 9,
            studied_today: true,
            last_activity_date: '2026-12-16',
          },
          weekly_goal: {
            week_start_date: '2026-12-14',
            week_end_date: '2026-12-20',
            target_days: profileState.weekly_study_goal_days,
            active_days: 3,
            remaining_days: Math.max(0, profileState.weekly_study_goal_days - 3),
            goal_met: 3 >= profileState.weekly_study_goal_days,
            days: [
              {
                date: '2026-12-14',
                is_today: false,
                is_future: false,
                active: true,
                activity_count: 2,
              },
              {
                date: '2026-12-15',
                is_today: false,
                is_future: false,
                active: true,
                activity_count: 1,
              },
              {
                date: '2026-12-16',
                is_today: true,
                is_future: false,
                active: true,
                activity_count: 2,
              },
              {
                date: '2026-12-17',
                is_today: false,
                is_future: true,
                active: false,
                activity_count: 0,
              },
              {
                date: '2026-12-18',
                is_today: false,
                is_future: true,
                active: false,
                activity_count: 0,
              },
              {
                date: '2026-12-19',
                is_today: false,
                is_future: true,
                active: false,
                activity_count: 0,
              },
              {
                date: '2026-12-20',
                is_today: false,
                is_future: true,
                active: false,
                activity_count: 0,
              },
            ],
          },
          roadmap: {
            plan_goal: 'Đạt chuẩn giao tiếp công việc B1',
            focus_goal: null,
            goals: [],
          },
        },
      });
    }
    if (path === '/api/v1/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          weakest_skills: [
            {
              skill: 'speaking',
              normalized_score: 46,
              rationale: 'Phản xạ trả lời câu hỏi ngắn trong cuộc họp',
            },
          ],
          recommended_modes: [],
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/progress/timeline`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          total_study_hours: 14.5,
          total_completed_lessons: 4,
          reassessment_due: false,
          next_milestone_label: 'Tái đánh giá sau 8 buổi',
          lessons_since_last_assessment: 4,
          recommended_cadence_lessons: 8,
          points: [
            {
              id: 'pt-1',
              recorded_at: '2026-11-15T09:00:00.000Z',
              source: 'placement',
              label: 'Đầu vào',
              overall_score: 54,
              skills: { listening: 62, reading: 46, writing: null, speaking: null },
            },
            {
              id: 'pt-2',
              recorded_at: '2026-12-10T09:00:00.000Z',
              source: 'assessment',
              label: 'Đánh giá chặng 1',
              overall_score: 68,
              skills: { listening: 74, reading: 62, writing: null, speaking: null },
            },
          ],
        },
      });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({
        json: {
          framework: {
            id: frameworkId,
            student_id: studentId,
            enrollment_id: enrollmentId,
            assessment_mode: 'full',
            status: 'active',
            entry_cefr: 'A2',
            target_cefr: 'B1',
            provenance: 'ai_live',
            approved_by: teacherId,
            approved_at: NOW,
            version: 2,
            created_at: NOW,
            updated_at: NOW,
            validation_report: PASSING_VALIDATION,
            learner_profile: {
              entry_cefr: 'A2',
              target_cefr: 'B1',
              skill_scores: { listening: 74, reading: 52 },
              skill_cefr: { listening: 'B1', reading: 'A2' },
              estimated_skills: ['writing', 'speaking'],
              strengths: ['Nghe ý chính thông báo ngắn'],
              priority_gaps: [
                {
                  id: 'gap-reading-part7',
                  skill: 'reading',
                  topic: 'reading_comprehension_cross_doc',
                  label: 'Đọc hiểu văn bản kép theo mục tiêu general_english',
                  severity: 'high',
                  score: 42,
                },
              ],
              weak_topics: ['reading_comprehension_cross_doc'],
              goal_synthesis: {
                primary_goal: 'general_english',
                focus_skills: ['reading', 'listening'],
                weekly_minutes: 120,
                weekly_days: 4,
                session_minutes: 30,
              },
            },
            roadmap: {
              title: 'Lộ trình general_english A2 → B1',
              summary: 'Củng cố đọc hiểu và phản xạ nghe hiểu trong 12 tuần.',
              entry_cefr: 'A2',
              target_cefr: 'B1',
              total_weeks: 12,
              weekly_cadence: {
                sessions_per_week: 2,
                minutes_per_session: 60,
                self_study_minutes_per_week: 120,
              },
              module_outlines: [
                {
                  module_index: 1,
                  title: 'Chặng 1: Đọc hiểu văn bản · Part',
                  target_cefr: 'B1',
                  learning_objectives: ['Cải thiện kỹ năng đối chiếu Part 7 (42%)'],
                  topics: ['reading_comprehension_cross_doc'],
                  focus_skills: ['reading'],
                  estimated_lessons: 4,
                },
                {
                  module_index: 2,
                  title: 'Nghe hội thoại công sở',
                  target_cefr: 'B1',
                  learning_objectives: ['Nghe bắt mốc thời gian trong cuộc họp'],
                  topics: ['meetings'],
                  focus_skills: ['listening', 'speaking'],
                  estimated_lessons: 4,
                },
                {
                  module_index: 3,
                  title: 'Trình bày báo cáo ngắn',
                  target_cefr: 'B1',
                  learning_objectives: ['Tóm tắt kết quả công việc 3 ý rõ ràng'],
                  topics: ['presentations'],
                  focus_skills: ['speaking', 'writing'],
                  estimated_lessons: 4,
                },
              ],
            },
          },
          modules: [
            {
              id: module1Id,
              framework_id: frameworkId,
              module_index: 1,
              title: 'Chặng 1: Đọc hiểu văn bản · Part',
              target_cefr: 'B1',
              learning_objectives: ['Luyện đọc hiểu Part 7 tốc độ cao'],
              topics: ['reading_comprehension_cross_doc'],
              status: 'approved',
              synced_plan_id: null,
              approved_by: teacherId,
              approved_at: NOW,
              version: 1,
              created_at: NOW,
              updated_at: NOW,
              lessons: [
                {
                  id: lesson1Id,
                  lesson_index: 1,
                  booked_lesson_id: null,
                  title: 'Đọc lướt email đôi Part 7',
                  plan: { duration_minutes: 60 },
                  status: 'approved',
                  created_at: NOW,
                  updated_at: NOW,
                },
              ],
            },
            {
              id: module2Id,
              framework_id: frameworkId,
              module_index: 2,
              title: 'Bản nháp nội bộ chưa duyệt — KHÔNG HIỂN THỊ',
              target_cefr: 'B1',
              learning_objectives: ['Nháp nội bộ giáo viên'],
              topics: ['draft-only'],
              status: 'pending_review',
              synced_plan_id: null,
              approved_by: null,
              approved_at: null,
              version: 1,
              created_at: NOW,
              updated_at: NOW,
              lessons: [],
            },
            {
              id: module3Id,
              framework_id: frameworkId,
              module_index: 3,
              title: 'Trình bày báo cáo ngắn',
              target_cefr: 'B1',
              learning_objectives: ['Tóm tắt kết quả công việc 3 ý rõ ràng'],
              topics: ['presentations'],
              status: 'pending_review',
              synced_plan_id: null,
              approved_by: null,
              approved_at: null,
              version: 1,
              created_at: NOW,
              updated_at: NOW,
              lessons: [],
            },
          ],
          packages: [],
          notice: null,
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto('/student/lo-trinh');

  // 1. Scoreboard: current -> target, 2 measured skills + 2 honest unmeasured ("Chưa đo")
  const scoreboard = page.getByTestId('roadmap-scoreboard');
  await expect(scoreboard).toBeVisible();
  await expect(scoreboard.getByText('A2 → B1', { exact: true })).toBeVisible();
  await expect(scoreboard.getByText('74/100', { exact: true })).toBeVisible();
  await expect(scoreboard.getByText('52/100', { exact: true })).toBeVisible();
  await expect(scoreboard.getByText('Chưa đo', { exact: true })).toHaveCount(2);
  await expect(scoreboard.getByText('Xác nhận ở buổi 1–1', { exact: true })).toHaveCount(2);
  await expect(scoreboard).not.toContainText('general_english');

  // Redundant 2-tab pill bar hidden when no teacher-published Plan exists
  await expect(page.getByRole('tab', { name: 'Mục tiêu & minh chứng khóa học' })).toHaveCount(0);

  const weeklyRhythm = page.getByTestId('roadmap-weekly-rhythm');
  await expect(weeklyRhythm.getByText('3/4 ngày', { exact: true })).toBeVisible();

  // 2. Goal Edit Modal -> real PATCH /api/v1/students/:id with CSRF
  await page.getByTestId('roadmap-edit-goal-btn').click();
  const goalDialog = page.getByRole('dialog', { name: 'Sửa mục tiêu học', exact: true });
  await expect(goalDialog).toBeVisible();
  await goalDialog.getByLabel('Trình độ CEFR mục tiêu').selectOption('B2');
  await goalDialog.getByLabel('Số ngày học mỗi tuần').selectOption('5');
  await goalDialog.getByLabel('Mô tả mục tiêu').fill('Giao tiếp thuyết trình dự án B2');
  await goalDialog.getByRole('button', { name: 'Lưu mục tiêu', exact: true }).click();

  await expect
    .poll(() => lastPatchBody)
    .toMatchObject({
      version: 2,
      cefr_target: 'B2',
      weekly_study_goal_days: 5,
      target_description: 'Giao tiếp thuyết trình dự án B2',
    });
  expect(lastPatchCsrf).toBe('c'.repeat(64));
  await expect(goalDialog).toHaveCount(0);
  await expect(scoreboard.getByText('A2 → B2', { exact: true })).toBeVisible();
  await expect(
    scoreboard.getByRole('heading', { name: 'Giao tiếp thuyết trình dự án B2', exact: true }),
  ).toBeVisible();
  await expect(weeklyRhythm.getByText('3/5 ngày', { exact: true })).toBeVisible();

  // 3. Competency Radar Modal ("Hồ sơ năng lực") + contextual link to full teacher evaluations
  await expect(
    page.getByRole('navigation', { name: 'Nội dung hồ sơ học', exact: true }),
  ).toHaveCount(0);
  await page.getByTestId('roadmap-radar-toggle-btn').click();
  const radarDialog = page.getByRole('dialog', { name: 'Hồ sơ năng lực', exact: true });
  await expect(radarDialog).toBeVisible();
  await expect(radarDialog.getByTestId('pce-radar-modal-content')).toBeVisible();
  await expect(radarDialog.getByTestId('pce-competency-radar')).toBeVisible();
  await expect(
    radarDialog.getByRole('link', { name: 'Xem đầy đủ phiếu đánh giá từ giáo viên' }),
  ).toHaveAttribute('href', `/student/nang-luc?ho-so=${enrollmentId}`);
  await page.keyboard.press('Escape');
  await expect(radarDialog).toHaveCount(0);

  // 4. Today's Actions & Vocab Strip (zero FSRS jargon)
  const todayTasks = page.getByTestId('roadmap-today-tasks');
  await expect(todayTasks).toBeVisible();
  await expect(todayTasks.getByText('1/2 việc', { exact: true })).toBeVisible();
  await expect(todayTasks.getByText('Luyện đọc hiểu Part 7 trong 15 phút')).toBeVisible();
  await expect(todayTasks.getByRole('link', { name: 'Luyện ngay' })).toBeVisible();

  const vocabStrip = page.getByTestId('roadmap-vocab-strip');
  await expect(vocabStrip).toBeVisible();
  await expect(vocabStrip.getByText('12 thẻ cần ôn hôm nay', { exact: true })).toBeVisible();
  await expect(vocabStrip.getByRole('link', { name: 'Ôn từ', exact: true })).toBeVisible();

  // 5. 1-1 Next Lesson (target="_blank" rel="noopener noreferrer"), Lesson History link & Pending Homework
  const oneOnOneCard = page.getByTestId('roadmap-1v1-card');
  await expect(oneOnOneCard).toBeVisible();
  await expect(oneOnOneCard.getByRole('link', { name: 'Lịch sử buổi học' })).toHaveAttribute(
    'href',
    `/student/lich-su-hoc?ho-so=${enrollmentId}`,
  );
  await expect(oneOnOneCard.getByText('Giáo viên: Cô Lan', { exact: true })).toBeVisible();
  const joinClassroomLink = oneOnOneCard.getByRole('link', { name: 'Vào lớp học' });
  await expect(joinClassroomLink).toBeVisible();
  await expect(joinClassroomLink).toHaveAttribute('target', '_blank');
  await expect(joinClassroomLink).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(joinClassroomLink).toHaveAttribute('aria-describedby', /.+/);
  await expect(oneOnOneCard.getByText('Đọc hiểu email báo cáo tiến độ tuần')).toBeVisible();
  await expect(oneOnOneCard.getByRole('link', { name: 'Làm bài', exact: true })).toBeVisible();

  // 6. Weekly Rhythm 7-day strip
  await expect(weeklyRhythm).toBeVisible();
  await expect(weeklyRhythm.getByText('3/5 ngày', { exact: true })).toBeVisible();
  await expect(weeklyRhythm.getByText('4 ngày liên tiếp', { exact: true })).toBeVisible();
  const dayTiles = weeklyRhythm.getByRole('list', { name: 'Nhịp độ học 7 ngày trong tuần' });
  await expect(dayTiles.getByRole('listitem')).toHaveCount(7);

  // 7. Interactive Vertical Learning Path: single active "Đang học", expanded by default showing next lessons/topics, expandable upcoming stage, healed title, zero "general_english", pending drafts hidden
  const stagesSection = page.getByTestId('roadmap-stages-section');
  await expect(stagesSection).toBeVisible();
  await expect(stagesSection.locator('[data-stage-state="current"]')).toHaveCount(1);
  await expect(stagesSection.getByText('Đang học', { exact: true })).toHaveCount(1);
  await expect(
    stagesSection.getByRole('heading', { name: 'Đọc hiểu văn bản · Part 7', exact: true }),
  ).toBeVisible();
  await expect(stagesSection.getByTestId('roadmap-stage-body-1')).toBeVisible();
  await expect(stagesSection.getByTestId('roadmap-stage-body-1')).toContainText('Bước tiếp theo');
  await expect(
    stagesSection.getByTestId('roadmap-stage-body-1').getByRole('link', { name: /Luyện bước này/ }),
  ).toBeVisible();
  // Clicking stage 2 expands stage 2 preview cleanly
  await stagesSection.getByTestId('roadmap-stage-toggle-2').click();
  await expect(stagesSection.getByTestId('roadmap-stage-body-2')).toBeVisible();
  // Re-open stage 1 for remaining checks
  await stagesSection.getByTestId('roadmap-stage-toggle-1').click();
  await expect(stagesSection.getByTestId('roadmap-stage-body-1')).toBeVisible();
  await expect(page.getByText('Bản nháp nội bộ chưa duyệt — KHÔNG HIỂN THỊ')).toHaveCount(0);

  // 8. Weaknesses & Progress Timeline
  const weaknessesCard = page.getByTestId('roadmap-weaknesses-card');
  await expect(weaknessesCard).toBeVisible();
  await expect(weaknessesCard.getByText(/Đọc hiểu văn bản kép/)).toBeVisible();
  await expect(weaknessesCard.getByRole('link', { name: 'Luyện ngay' }).first()).toBeVisible();

  const progressCard = page.getByTestId('roadmap-progress-card');
  await expect(progressCard).toBeVisible();
  await expect(progressCard.getByRole('link', { name: 'Xem chi tiết tiến bộ' })).toBeVisible();
  await expect(progressCard.locator('svg').first()).toBeVisible();

  // 9. Global copy cleanliness: zero FSRS, zero general_english
  const fullBodyText = await page.locator('main').innerText();
  expect(fullBodyText).not.toContain('FSRS');
  expect(fullBodyText).not.toContain('general_english');

  // 10. Approved PCE lesson materials preserved right below (single heading, healed title)
  const pceLessons = page.getByTestId('pce-student-roadmap');
  await expect(pceLessons).toBeVisible();
  await expect(
    pceLessons.getByRole('heading', { name: 'Bài học đã sẵn sàng', exact: true }),
  ).toHaveCount(1);
  await expect(
    pceLessons.getByRole('heading', { name: 'Đọc hiểu văn bản · Part 7', exact: true }),
  ).toBeVisible();
  await expect(pceLessons.getByText('Buổi 1: Đọc lướt email đôi Part 7')).toBeVisible();

  // 11. Dark Mode rendering + zero horizontal overflow
  await expectZeroHorizontalOverflow(page);
  await page.getByTestId('learner-theme-toggle').first().click();
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveAttribute(
    'data-learner-theme',
    'dark',
  );
  await expect(scoreboard).toBeVisible();
  await expect(stagesSection).toBeVisible();
  await expectZeroHorizontalOverflow(page);

  // 12. Mobile 390px zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(scoreboard).toBeVisible();
  await expect(todayTasks).toBeVisible();
  await expect(stagesSection).toBeVisible();
  await expectZeroHorizontalOverflow(page);
});

test('Empty / zero-activity student state on /student/lo-trinh renders honest Vietnamese empty states with zero NaN, undefined, or fake scores', async ({
  page,
}) => {
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    }
    if (path === '/api/v1/student/first-conversation') {
      return route.fulfill({ json: { available: false } });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [enrollmentRecord], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: enrollmentRecord });
    }
    if (path === `/api/v1/students/${studentId}`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === '/api/v1/ai-practice/study-summary') {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === '/api/v1/ai-practice/recommendations') {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/progress/timeline`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          total_study_hours: 0,
          total_completed_lessons: 0,
          reassessment_due: false,
          next_milestone_label: null,
          lessons_since_last_assessment: 0,
          recommended_cadence_lessons: 8,
          points: [],
        },
      });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({
        json: {
          framework: {
            id: frameworkId,
            student_id: studentId,
            enrollment_id: enrollmentId,
            assessment_mode: 'quick',
            status: 'draft_preview',
            entry_cefr: 'A1',
            target_cefr: 'A2',
            provenance: 'deterministic_fallback',
            approved_by: null,
            approved_at: null,
            version: 1,
            created_at: NOW,
            updated_at: NOW,
            validation_report: PASSING_VALIDATION,
            learner_profile: {
              entry_cefr: 'A1',
              target_cefr: 'A2',
              skill_scores: {},
              skill_cefr: {},
              estimated_skills: ['listening', 'reading', 'writing', 'speaking'],
              strengths: [],
              priority_gaps: [],
              weak_topics: [],
            },
            roadmap: {
              title: 'Lộ trình nền tảng A1 → A2',
              summary: 'Khởi động giao tiếp căn bản.',
              entry_cefr: 'A1',
              target_cefr: 'A2',
              total_weeks: 8,
              module_outlines: [],
            },
          },
          modules: [],
          packages: [],
          notice: null,
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto('/student/lo-trinh');

  const scoreboard = page.getByTestId('roadmap-scoreboard');
  await expect(scoreboard).toBeVisible();
  await expect(scoreboard.getByText('A1 → A2', { exact: true })).toBeVisible();
  await expect(scoreboard.getByText('Chưa đo', { exact: true })).toHaveCount(4);
  await expect(scoreboard.getByText('Xác nhận ở buổi 1–1', { exact: true })).toHaveCount(4);

  const todayTasks = page.getByTestId('roadmap-today-tasks');
  await expect(
    todayTasks.getByText(
      'Chưa có nhiệm vụ bắt buộc hôm nay. Bạn có thể tự luyện thêm theo mục tiêu.',
    ),
  ).toBeVisible();

  const vocabStrip = page.getByTestId('roadmap-vocab-strip');
  await expect(vocabStrip.getByText('Chưa có thẻ từ nào', { exact: true })).toBeVisible();

  const oneOnOneCard = page.getByTestId('roadmap-1v1-card');
  await expect(oneOnOneCard.getByText('Chưa có buổi học 1–1 nào được đặt lịch.')).toBeVisible();
  await expect(oneOnOneCard.getByText('Không có bài tập tồn', { exact: true })).toBeVisible();

  const weeklyRhythm = page.getByTestId('roadmap-weekly-rhythm');
  await expect(weeklyRhythm.getByText('0/4 ngày', { exact: true })).toBeVisible();
  await expect(weeklyRhythm.getByText('0 ngày liên tiếp', { exact: true })).toBeVisible();

  const stagesSection = page.getByTestId('roadmap-stages-section');
  await expect(
    stagesSection.getByText('Chưa có giai đoạn lộ trình nào được thiết lập cho hồ sơ này.'),
  ).toBeVisible();

  const weaknessesCard = page.getByTestId('roadmap-weaknesses-card');
  await expect(weaknessesCard.getByText(/Chưa ghi nhận điểm yếu cụ thể/)).toBeVisible();

  const progressCard = page.getByTestId('roadmap-progress-card');
  await expect(progressCard.getByText(/Chưa đủ dữ liệu để vẽ xu hướng/)).toBeVisible();

  const mainText = await page.locator('main').innerText();
  expect(mainText).not.toContain('NaN');
  expect(mainText).not.toContain('undefined');
  expect(mainText).not.toContain('2.5');
  expect(mainText).not.toContain('FSRS');
  expect(mainText).not.toContain('general_english');

  await expectZeroHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectZeroHorizontalOverflow(page);
});
