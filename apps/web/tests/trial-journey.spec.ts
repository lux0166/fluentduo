import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { User } from '../src/api';

const NOW = '2026-12-05T09:00:00.000Z';
const studentId = '11111111-1111-4111-8111-111111111201';
const frameworkId = '11111111-1111-4111-8111-111111111202';
const trialCourseId = '11111111-1111-4111-8111-111111111203';
const paidCourseId = '11111111-1111-4111-8111-111111111204';
const generalTeacherId = '11111111-1111-4111-8111-111111111205';
const matchedTeacherId = '11111111-1111-4111-8111-111111111206';
const slotId = '11111111-1111-4111-8111-111111111207';
const trialEnrollmentId = '11111111-1111-4111-8111-111111111208';

const screenshotDir = process.env.TRIAL_SCREENSHOT_DIR;

async function maybeScreenshot(page: Page, filename: string, fullPage = false) {
  if (!screenshotDir) return;
  await page.screenshot({ path: join(screenshotDir, filename), fullPage });
}

const studentUser: User = {
  id: studentId,
  display_name: 'Minh Học Viên',
  email: 'minh.trial@example.invalid',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: NOW,
};

const sampleRoadmap = {
  framework: {
    id: frameworkId,
    student_id: studentId,
    enrollment_id: null,
    assessment_mode: 'full',
    status: 'draft_preview',
    entry_cefr: 'A2',
    target_cefr: 'B1',
    provenance: 'ai_live',
    approved_by: null,
    approved_at: null,
    version: 1,
    created_at: NOW,
    updated_at: NOW,
    validation_report: {
      passed: true,
      validated_at: NOW,
      axes: {
        difficulty: { passed: true, score: 100, notes: ['CEFR A2 → B1'], issues: [] },
        accuracy: { passed: true, score: 100, notes: ['Đủ 4 module'], issues: [] },
        copyright: { passed: true, score: 100, notes: ['Nguồn R2 đã kiểm duyệt'], issues: [] },
        rubric: { passed: true, score: 100, notes: ['Tiêu chí rõ ràng'], issues: [] },
      },
      issues: [],
    },
    learner_profile: {
      entry_cefr: 'A2',
      target_cefr: 'B1',
      skill_scores: { listening: 40, reading: 20, speaking: 30, writing: 22 },
      skill_cefr: { listening: 'A2', reading: 'A1', speaking: 'A1', writing: 'A1' },
      estimated_skills: ['speaking', 'writing'],
      kg_seed_nodes: [
        {
          node_key: 'seed:deep:part_1',
          label: 'Part 1 · Tranh',
          mastery_state: 'mastered',
          mastery_score: 67,
        },
        {
          node_key: 'seed:deep:part_2',
          label: 'Part 2 · Hỏi-Đáp',
          mastery_state: 'weak',
          mastery_score: 20,
        },
        {
          node_key: 'seed:deep:part_3',
          label: 'Part 3 · Hội thoại',
          mastery_state: 'weak',
          mastery_score: 17,
        },
        {
          node_key: 'seed:deep:part_4',
          label: 'Part 4 · Bài nói',
          mastery_state: 'mastered',
          mastery_score: 67,
        },
        {
          node_key: 'seed:deep:part_5',
          label: 'Part 5 · Ngữ pháp',
          mastery_state: 'weak',
          mastery_score: 13,
        },
        {
          node_key: 'seed:deep:part_6',
          label: 'Part 6 · Đoạn văn',
          mastery_state: 'weak',
          mastery_score: 25,
        },
        {
          node_key: 'seed:deep:part_7',
          label: 'Part 7 · Đọc hiểu',
          mastery_state: 'weak',
          mastery_score: 25,
        },
      ],
      strengths: ['Nghe mô tả tranh (Part 1) (67%)', 'Đọc hiểu đoạn ngắn (Part 7) (63%)'],
      priority_gaps: [
        {
          id: 'gap-part5',
          skill: 'reading',
          topic: 'grammar',
          label: 'Part 5 · Ngữ pháp lõi',
          severity: 'high',
          score: 35,
        },
        {
          id: 'gap-part2',
          skill: 'listening',
          topic: 'qa',
          label: 'Part 2 · Nghe hỏi - đáp',
          severity: 'high',
          score: 40,
        },
      ],
      weak_topics: ['grammar', 'qa'],
      evidence_summary: 'Kết quả đánh giá 7 Part xác định mức A2, mục tiêu B1.',
      goal_synthesis: {
        primary_goal: 'work',
        focus_skills: ['listening', 'speaking'],
        weekly_minutes: 135,
        weekly_days: 3,
        session_minutes: 45,
      },
    },
    roadmap: {
      title: 'Giao tiếp công việc A2 → B1',
      summary: 'Củng cố phản xạ nghe hỏi đáp và ngữ pháp ứng dụng công sở.',
      entry_cefr: 'A2',
      target_cefr: 'B1',
      total_weeks: 12,
      weekly_cadence: {
        sessions_per_week: 3,
        minutes_per_session: 45,
        self_study_minutes_per_week: 90,
      },
      module_outlines: [
        {
          module_index: 1,
          title: 'Module 1 · Hoàn thành câu · Part 5',
          target_cefr: 'B1',
          learning_objectives: ['Học liệu: Reading & Grammar Core'],
          topics: ['grammar'],
          focus_skills: ['reading', 'writing'],
          estimated_lessons: 4,
        },
        {
          module_index: 2,
          title: 'Module 2 · Hỏi - Đáp · Part 2',
          target_cefr: 'B1',
          learning_objectives: ['Học liệu: Listening Q&A Audio'],
          topics: ['qa'],
          focus_skills: ['listening', 'speaking'],
          estimated_lessons: 4,
        },
      ],
      disclaimer: 'Đề xuất AI sơ bộ — giáo viên xác nhận khi ghi danh',
    },
  },
  modules: [],
  packages: [],
  notice: 'Đề xuất AI sơ bộ — giáo viên xác nhận khi ghi danh',
};

function makeCatalog(options: { trialUsed?: boolean; trialEnrollmentId?: string | null } = {}) {
  const enrolledTrialId = options.trialEnrollmentId ?? null;
  return {
    trial_used: Boolean(options.trialUsed),
    items: [
      {
        id: trialCourseId,
        code: 'TRIAL-FREE-2',
        title: 'Học thử 1-1 miễn phí',
        description: 'Trải nghiệm 2 buổi 1-1 cùng giáo viên và Tự luyện AI.',
        cefr_from: 'A1',
        cefr_to: 'B2',
        package_units: 2,
        lesson_duration_minutes: 60,
        price_vnd: 0,
        onboarding_policy: 'flexible',
        syllabus_json: [{ title: 'Chẩn đoán & phản xạ 1-1', lessons_count: 2 }],
        active: true,
        version: 1,
        created_at: NOW,
        is_trial_eligible: true,
        already_enrolled: Boolean(enrolledTrialId),
        active_enrollment_id: enrolledTrialId,
      },
      {
        id: paidCourseId,
        code: 'WORK-B1-12',
        title: 'Tiếng Anh Công Việc A2 → B1',
        description: 'Lộ trình 12 buổi 1-1 nâng phản xạ họp và thuyết trình.',
        cefr_from: 'A2',
        cefr_to: 'B1',
        package_units: 12,
        lesson_duration_minutes: 60,
        price_vnd: 3600000,
        onboarding_policy: 'flexible',
        syllabus_json: [{ title: 'Họp & Email công việc', lessons_count: 6 }],
        active: true,
        version: 1,
        created_at: NOW,
        is_trial_eligible: false,
        already_enrolled: false,
        active_enrollment_id: null,
      },
    ],
  };
}

function makeTeachers() {
  return {
    items: [
      {
        id: generalTeacherId,
        display_name: 'Thầy Nam',
        headline: 'Giáo viên nền tảng cơ bản',
        bio: 'Kinh nghiệm 4 năm giảng dạy.',
        specialties: 'Phát âm cơ bản',
        timezone: 'Asia/Ho_Chi_Minh',
        created_at: '2026-10-02T00:00:00Z',
      },
      {
        id: matchedTeacherId,
        display_name: 'Cô Hà',
        headline: 'Chuyên luyện A2 – B1 công việc',
        bio: 'Đồng hành cùng người đi làm.',
        specialties: 'A2, Business English, phỏng vấn',
        timezone: 'Asia/Ho_Chi_Minh',
        created_at: '2026-10-01T00:00:00Z',
      },
    ],
    next_cursor: null,
  };
}

test('proposal CTA completes onboarding via PATCH, opens preselected 2-unit trial modal, and ranks matched teacher first', async ({
  page,
}) => {
  let step: 'proposal' | 'completed' = 'proposal';
  const patchPayloads: Array<Record<string, unknown>> = [];
  const futureStart = new Date(Date.now() + 2 * 86_400_000);
  const futureEnd = new Date(futureStart.getTime() + 60 * 60_000);

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          available: true,
          step,
          offer_pending: step !== 'completed',
          answers: {
            goal: 'work',
            scenario_choice: 'work_meeting',
            capacity: { mode: 'known', days: 3, minutes: 45 },
            deadline: 'month',
            barrier: 'listening',
          },
          goal_hint: null,
          guidance: null,
          proposal: {
            headline: 'Giao tiếp công việc A2 → B1',
            reason: 'Đề xuất theo kết quả đánh giá chuyên sâu 7 Part.',
            basis: { mode: 'deep_diagnostic', assessment_revision: 1 },
            activities: [],
          },
          version: step === 'completed' ? 4 : 3,
          assessment_enabled: true,
          assessment_mode: 'full',
          assessment_satisfied: true,
          assessment_revision: 1,
          assessment_pending: false,
          assessment_consent: false,
          stage1_framework_id: frameworkId,
        },
      });
    }
    if (path === '/api/v1/student/first-conversation' && req.method() === 'PATCH') {
      const body = req.postDataJSON() as Record<string, unknown>;
      patchPayloads.push(body);
      if (body.action === 'complete') {
        step = 'completed';
      }
      return route.fulfill({ status: 204, body: '' });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({ json: makeCatalog({ trialUsed: false }) });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: sampleRoadmap });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({ json: makeTeachers() });
    }
    if (path === '/api/v1/lesson-slots') {
      return route.fulfill({
        json: [
          {
            availability_id: slotId,
            teacher_id: matchedTeacherId,
            starts_at: futureStart.toISOString(),
            ends_at: futureEnd.toISOString(),
          },
        ],
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // Desktop viewport on /student/bat-dau (proposal)
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student/bat-dau');

  const ctaBtn = page.getByRole('button', { name: /Nhận 2 buổi học thử miễn phí/ });
  await expect(ctaBtn).toBeVisible();
  await expect(page.getByTestId('pce-student-roadmap')).toBeVisible();
  await expect(page.getByTestId('pce-ai-summary')).toBeVisible();
  await expect(
    page.getByTestId('pce-ai-summary').getByText('Alex · Gia sư AI', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByTestId('pce-student-roadmap').getByText('Ước lượng', { exact: true }).first(),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-proposal-1366x650.png', true);

  // Mobile viewport check on proposal
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(ctaBtn).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-proposal-390x844.png', true);

  // Click primary CTA -> PATCH complete -> navigate to /student/khoa-hoc -> modal auto-opens
  await page.setViewportSize({ width: 1366, height: 650 });
  await ctaBtn.click();

  await expect(page).toHaveURL(/\/student\/khoa-hoc$/);
  expect(patchPayloads.some((p) => p.action === 'complete')).toBe(true);

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Đăng ký học thử 1-1: Học thử 1-1 miễn phí/)).toBeVisible();
  await expect(dialog.getByText(/2 buổi/)).toBeVisible();

  // Case (d): Matched teacher with A2 & Business specialties ranks first with "Phù hợp" suffix
  const teacherSelect = dialog.getByLabel('Giáo viên phụ trách');
  await expect(teacherSelect.locator('option')).toHaveCount(3);
  const optionTexts = await teacherSelect.locator('option').allTextContents();
  expect(optionTexts[1]).toContain('Cô Hà');
  expect(optionTexts[1]).toContain('Phù hợp');
  expect(optionTexts[2]).toContain('Thầy Nam');
  expect(optionTexts[2]).not.toContain('Phù hợp');
});

test('/student without enrollment renders AI roadmap and trial CTA, and switches CTA when trial_used is true', async ({
  page,
}) => {
  let trialUsed = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          available: true,
          step: 'completed',
          offer_pending: false,
          answers: { goal: 'work' },
          goal_hint: null,
          guidance: null,
          proposal: {
            headline: 'Giao tiếp công việc A2 → B1',
            reason: 'Đề xuất theo kết quả đánh giá.',
            activities: [],
          },
          version: 4,
          assessment_enabled: true,
          assessment_mode: 'full',
          assessment_satisfied: true,
          assessment_revision: 1,
          assessment_pending: false,
          assessment_consent: false,
          stage1_framework_id: frameworkId,
        },
      });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({ json: makeCatalog({ trialUsed }) });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: sampleRoadmap });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/student/enrollment-request') {
      return route.fulfill({ json: { course_id: null, request: null } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // Case (b): /student with 0 enrollments and trial available
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student');
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nhận 2 buổi học thử miễn phí' })).toBeVisible();
  await expect(page.getByTestId('pce-student-roadmap')).toBeVisible();
  await expect(page.getByText(/Liên hệ quản trị/)).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-student-empty-1366x650.png');

  // Mobile viewport check on /student without enrollment
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByTestId('pce-student-roadmap')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-student-empty-390x844.png');

  // Pre-enrollment /student/lo-trinh captures and verifies learner-friendly copy
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student/lo-trinh');
  await expect(page.getByText('Lộ trình cá nhân: AI đề xuất, giáo viên duyệt.')).toBeVisible();
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByTestId('pce-student-roadmap')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-roadmap-pre-enrollment-1366x650.png', true);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-roadmap-pre-enrollment-390x844.png', true);

  // Case (c): trial_used = true -> CTA switches to "Chọn gói học"
  trialUsed = true;
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student');
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Chọn gói học' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Nhận 2 buổi học thử miễn phí/ })).toHaveCount(0);
});

test('enrolled trial learner sees trial journey stepper on /student and single AI roadmap without legacy overlap on /student/lo-trinh', async ({
  page,
}) => {
  const enrollment = {
    id: trialEnrollmentId,
    student_id: studentId,
    mentor_id: matchedTeacherId,
    course_id: trialCourseId,
    course_title_snapshot: 'Học thử 1-1 miễn phí',
    package_units_snapshot: 2,
    agreed_price_vnd: 0,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: NOW,
  };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          available: true,
          step: 'completed',
          offer_pending: false,
          answers: { goal: 'work' },
          goal_hint: null,
          guidance: null,
          proposal: {
            headline: 'Giao tiếp công việc A2 → B1',
            reason: 'Đề xuất theo kết quả bài kiểm tra đầu vào.',
            activities: [],
          },
          version: 4,
          assessment_enabled: true,
          assessment_mode: 'full',
          assessment_satisfied: true,
          assessment_revision: 1,
          assessment_pending: false,
          assessment_consent: false,
          stage1_framework_id: frameworkId,
        },
      });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 2, reserved: 0, consumed: 0 },
        },
      });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/learning-plans`) {
      return route.fulfill({
        json: {
          items: [
            {
              id: '11111111-1111-4111-8111-111111111299',
              enrollment_id: trialEnrollmentId,
              revision: 1,
              status: 'published',
              published_at: NOW,
              summary: 'Lộ trình mục tiêu cũ',
              items: [
                {
                  id: '11111111-1111-4111-8111-111111111298',
                  sequence_no: 1,
                  skill: 'speaking',
                  objective: 'Mục tiêu cũ không nên lặp',
                },
              ],
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({
        json: makeCatalog({ trialUsed: true, trialEnrollmentId }),
      });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: sampleRoadmap });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({ json: makeTeachers() });
    }
    if (path === '/api/v1/scheduling/limits') {
      return route.fulfill({
        json: { max_range_ms: 14 * 86_400_000, min_lead_ms: 3_600_000 },
      });
    }
    if (path === '/api/v1/student/enrollment-request') {
      return route.fulfill({ json: { course_id: null, request: null } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student');
  const journeyCard = page.getByTestId('student-trial-journey');
  await expect(journeyCard).toBeVisible();
  await expect(journeyCard.getByText('Hành trình học thử', { exact: true })).toBeVisible();
  await expect(journeyCard.getByText('Đã học 0/2 buổi', { exact: true })).toBeVisible();
  await expect(journeyCard.locator('li[aria-current="step"]')).toContainText('Đặt buổi 1');
  await expect(
    page
      .getByTestId('student-today-roadmap-card')
      .getByText('Giáo viên đang chuẩn bị bài chặng 1. Bạn vẫn đặt lịch được.'),
  ).toBeVisible();
  await expect(page.getByText('Số buổi học', { exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-today-enrolled-1366x650.png', true);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(journeyCard).toBeVisible();
  await expect(page.getByText('Số buổi học', { exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-today-enrolled-390x844.png', true);

  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student/lo-trinh');
  const roadmap = page.getByTestId('pce-student-roadmap');
  await expect(roadmap).toBeVisible();
  await expect(roadmap.getByText('Giáo viên đang xem xét', { exact: true })).toBeVisible();
  await expect(roadmap.getByText('Dự kiến 12 tuần', { exact: true })).toBeVisible();
  await expect(roadmap.getByText('Chặng 1', { exact: true })).toBeVisible();
  await expect(
    roadmap.getByText(
      'Trình độ chung A2 tính trên toàn bài; từng kỹ năng có thể cao hoặc thấp hơn.',
    ),
  ).toBeVisible();
  await expect(roadmap.getByText('Bản dự phòng')).toHaveCount(0);
  await expect(roadmap.getByRole('button', { name: 'Tạo lại' })).toHaveCount(0);
  await expect(page.getByTestId('pce-ai-summary')).toHaveCount(0);
  await expect(roadmap.getByText('Ước lượng', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tiến độ lộ trình', exact: true })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-roadmap-enrolled-1366x650.png', true);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-roadmap-enrolled-390x844.png', true);
});
