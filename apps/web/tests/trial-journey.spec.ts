import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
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
const unpaidEnrollmentId = '11111111-1111-4111-8111-111111111209';

const screenshotDir = process.env.TRIAL_SCREENSHOT_DIR;
const preEnrollmentScreenshotDir = process.env.PRE_ENROLLMENT_SCREENSHOT_DIR;

async function maybeScreenshot(page: Page, filename: string, fullPage = false) {
  if (!screenshotDir) return;
  await page.screenshot({ path: join(screenshotDir, filename), fullPage });
}

async function maybePreEnrollmentScreenshot(page: Page, filename: string, fullPage = false) {
  if (!preEnrollmentScreenshotDir) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(preEnrollmentScreenshotDir, filename), fullPage });
}

async function contrastRatio(target: Locator) {
  return target.evaluate((element) => {
    const parseColor = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (color: number[]) =>
      color.slice(0, 3).reduce((sum, channel, index) => {
        const normalized = channel / 255;
        return (
          sum +
          (normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4) *
            ([0.2126, 0.7152, 0.0722][index] ?? 0)
        );
      }, 0);
    let ancestor: Element | null = element;
    let background = [255, 255, 255];
    while (ancestor) {
      const color = parseColor(getComputedStyle(ancestor).backgroundColor);
      if (color.length === 3 || (color.length === 4 && (color[3] ?? 0) >= 0.9)) {
        background = color;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    const front = luminance(parseColor(getComputedStyle(element).color));
    const back = luminance(background);
    return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
  });
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function expectStandalonePreEnrollmentShell(page: Page) {
  await expect(page.getByTestId('student-pre-enrollment-shell')).toBeVisible();
  await expect(page.getByTestId('pre-enrollment-header')).toBeVisible();
  await expect(page.getByTestId('pre-enrollment-nav')).toBeVisible();
  await expect(page.getByTestId('learner-theme-toggle')).toBeVisible();
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveCount(0);
  await expect(page.locator('.learner-fleet-rail')).toHaveCount(0);
  await expect(page.locator('.learner-folder-tabs')).toHaveCount(0);
  await expect(page.locator('nav.nav-dock')).toHaveCount(0);
  await expect(page.getByTestId('learner-ai-fab')).toHaveCount(0);
  await expect(page.getByTestId('learner-ai-toggle')).toHaveCount(0);
  await expect(page.getByTestId('learner-ai-popup')).toHaveCount(0);
  await expect(page.getByTestId('learner-ai-pre-enrollment')).toHaveCount(0);
  await expect(page.getByTestId('learner-quick-search')).toHaveCount(0);
  await expect(page.locator('a[href="/student/thong-bao"]')).toHaveCount(0);
  await expect(page.locator('a[href="/student/tin-nhan"]')).toHaveCount(0);
  await expect(page.locator('a[href="/student/ho-tro"]')).toHaveCount(0);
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

function makeSampleRoadmap(enrollmentId: string | null = null) {
  return {
    framework: {
      id: frameworkId,
      student_id: studentId,
      enrollment_id: enrollmentId,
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
        skill_scores: { listening: 40, reading: 20, speaking: null, writing: null },
        skill_cefr: { listening: 'A2', reading: 'A1', speaking: null, writing: null },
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
        strengths: ['Nghe mô tả tranh (Part 1) (67%)', 'Nghe bài nói ngắn (Part 4) (67%)'],
        priority_gaps: [
          {
            id: 'gap-part5',
            skill: 'reading',
            topic: 'grammar',
            label: 'Part 5 · Ngữ pháp lõi',
            severity: 'high',
            score: 13,
          },
          {
            id: 'gap-part2',
            skill: 'listening',
            topic: 'qa',
            label: 'Part 2 · Nghe hỏi - đáp',
            severity: 'high',
            score: 20,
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
          {
            module_index: 3,
            title: 'Module 3 · Hội thoại công sở · Part 3',
            target_cefr: 'B1',
            learning_objectives: ['Học liệu: Office Dialogue Practice'],
            topics: ['conversations'],
            focus_skills: ['listening', 'speaking'],
            estimated_lessons: 4,
          },
          {
            module_index: 4,
            title: 'Module 4 · Đọc hiểu & Email · Part 7',
            target_cefr: 'B1',
            learning_objectives: ['Học liệu: Business Reading & Email'],
            topics: ['reading'],
            focus_skills: ['reading', 'writing'],
            estimated_lessons: 4,
          },
        ],
        disclaimer: 'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh',
      },
    },
    modules: [],
    packages: [],
    notice: 'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh',
  };
}

function makeCatalog(options: { trialUsed?: boolean; trialEnrollmentId?: string | null } = {}) {
  const enrolledTrialId = options.trialEnrollmentId ?? null;
  return {
    trial_used: Boolean(options.trialUsed),
    items: [
      {
        id: trialCourseId,
        code: 'TRIAL-FREE-1',
        title: 'Học thử 1-1 miễn phí',
        description: 'Trải nghiệm 1 buổi 1-1 cùng giáo viên và Tự luyện AI.',
        cefr_from: 'A1',
        cefr_to: 'B2',
        // Intentionally 8 to prove frontend hard-caps complimentary trial to 1 session.
        package_units: 8,
        lesson_duration_minutes: 60,
        price_vnd: 0,
        onboarding_policy: 'flexible',
        syllabus_json: [{ title: 'Chẩn đoán & phản xạ 1-1', lessons_count: 1 }],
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
        // Paid course with is_trial_eligible = true must remain purchasable after trial_used = true.
        is_trial_eligible: true,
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

test('proposal CTA completes onboarding via PATCH, opens preselected 1-unit trial modal, and ranks matched teacher first', async ({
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
      return route.fulfill({ json: makeSampleRoadmap(null) });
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

  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student/bat-dau');

  const ctaBtn = page.getByRole('button', { name: /Chọn lịch học thử miễn phí/ });
  await expect(ctaBtn).toBeVisible();
  const roadmap = page.getByTestId('pce-student-roadmap');
  await expect(roadmap).toBeVisible();
  await expect(
    roadmap.getByText('Đề xuất AI sơ bộ · Chưa ghi danh', { exact: true }),
  ).toBeVisible();
  await expect(
    roadmap.getByText('Đánh giá đầu vào Nghe – Đọc tổng quát (7 phần)', { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId('pce-ai-summary')).toBeVisible();
  await expect(
    page.getByTestId('pce-ai-summary').getByText('Nhận xét kết quả', { exact: true }),
  ).toBeVisible();
  await expect(
    roadmap.getByText('Chưa đo · GV xác nhận buổi 1', { exact: true }).first(),
  ).toBeVisible();
  await expect(roadmap.getByText('Ước lượng', { exact: true })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-proposal-1366x650.png', true);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(ctaBtn).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-proposal-390x844.png', true);

  // Click primary CTA -> PATCH complete -> navigate directly to standalone /student/de-xuat with inline 1-step booking panel
  await page.setViewportSize({ width: 1366, height: 650 });
  await ctaBtn.click();

  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  expect(patchPayloads.some((p) => p.action === 'complete')).toBe(true);
  await expectStandalonePreEnrollmentShell(page);

  const trialPanel = page.getByTestId('trial-offer-card');
  await expect(trialPanel).toBeVisible();
  await expect(trialPanel.getByText('Đặt buổi học thử miễn phí')).toBeVisible();
  await expect(trialPanel.getByText(/1–1 · 60 phút · 0 ₫/)).toBeVisible();
  await expect(trialPanel.getByText(/8 buổi/)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Matched teacher with A2 & Business specialties ranks first and is auto-selected; single popup handles slot selection
  const matchedOption = trialPanel.getByTestId(`trial-teacher-option-${matchedTeacherId}`);
  const generalOption = trialPanel.getByTestId(`trial-teacher-option-${generalTeacherId}`);
  await expect(matchedOption).toHaveAttribute('aria-pressed', 'true');
  await expect(generalOption).toHaveAttribute('aria-pressed', 'false');
  await expect(trialPanel.getByTestId('trial-slot-option')).toHaveCount(0);
  await expect(trialPanel.getByTestId('trial-sticky-open-popup')).toBeEnabled();
});

test('direct post-assessment landing opens standalone /student/de-xuat with 1x deduped fetches, zero LearnerShell chrome, minimal account menu, and Dark Mode AA contrast', async ({
  page,
}) => {
  let step: 'portrait' | 'completed' = 'portrait';
  let firstConvVersion = 3;
  let roadmapRequestsOnStudent = 0;
  let firstConvRequestsOnStudent = 0;
  let trackingStudentRequests = false;
  const patchActions: string[] = [];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          mode: 'quick',
          onboarding_step: step,
          onboarding_version: firstConvVersion,
          blueprint: 'quick-check-v1',
          speaking_mode: 'unavailable',
          speaking_prompt: 'Tell a coworker about a recent project update.',
          listening: {
            audio_path: '/audio/sample.mp3',
            transcript: 'Welcome to the weekly project sync.',
            questions: [],
          },
          deep_exam: null,
          session: {
            version: 2,
            listening_answers: { purpose: 'a', category: 'b', time: 'a', preparation: 'c' },
            listening_result: { gist: 2, details: 1 },
            speaking_consent: false,
            speaking_consent_mode: null,
            speaking_status: 'not_started',
            speaking_result: null,
            started_at: NOW,
            submitted_at: NOW,
          },
        },
      });
    }
    if (path === '/api/v1/student/first-conversation' && req.method() === 'GET') {
      if (trackingStudentRequests) firstConvRequestsOnStudent += 1;
      return route.fulfill({
        json: {
          available: true,
          step,
          offer_pending: step !== 'completed',
          answers: {
            goal: 'work',
            scenario_choice: 'work_meeting',
            capacity: { mode: 'known', days: 3, minutes: 45 },
          },
          goal_hint: null,
          guidance: null,
          proposal:
            step === 'completed'
              ? {
                  headline: 'Giao tiếp công việc A2 → B1',
                  reason: 'Đề xuất theo kết quả đánh giá đầu vào.',
                  basis: { mode: 'deep_diagnostic', assessment_revision: 1 },
                  activities: [],
                }
              : null,
          version: firstConvVersion,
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
      patchActions.push(String(body.action));
      firstConvVersion += 1;
      if (body.action === 'complete') {
        step = 'completed';
      }
      return route.fulfill({ status: 204, body: '' });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({ json: makeCatalog({ trialUsed: false }) });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      if (trackingStudentRequests) roadmapRequestsOnStudent += 1;
      return route.fulfill({ json: makeSampleRoadmap(null) });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({
        json: {
          items: makeTeachers().items.map((t) => ({
            ...t,
            upcoming_slots_count: 2,
            next_slot_at: new Date(Date.now() + 26 * 3_600_000).toISOString(),
          })),
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/lesson-slots') {
      const start = new Date(Date.now() + 26 * 3_600_000);
      const end = new Date(start.getTime() + 3_600_000);
      return route.fulfill({
        json: [
          {
            availability_id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
            teacher_id: matchedTeacherId,
            starts_at: start.toISOString(),
            ends_at: end.toISOString(),
          },
        ],
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/bat-dau/danh-gia');

  const continueBtn = page.getByRole('button', { name: /Xem lộ trình & nhận học thử/ });
  await expect(continueBtn).toBeVisible();

  // Competency Profile (Radar + CEFR scale) + 4 planned stages live on post-test results (/student/bat-dau/danh-gia)
  const postTestRoadmap = page.getByTestId('pce-student-roadmap');
  await expect(postTestRoadmap).toBeVisible();
  await expect(postTestRoadmap.getByTestId('pce-competency-radar')).toBeVisible();
  await expect(
    postTestRoadmap.getByText('Đánh giá đầu vào Nghe – Đọc tổng quát (7 phần)', { exact: true }),
  ).toBeVisible();
  await expect(
    postTestRoadmap.getByText('Chưa đo · GV xác nhận buổi 1', { exact: true }).first(),
  ).toBeVisible();
  await expect(postTestRoadmap.getByText('Ước lượng', { exact: true })).toHaveCount(0);
  await expect(postTestRoadmap.locator('.pce-module-card')).toHaveCount(4);
  await expect(page.locator('svg.pce-radar-svg circle[fill^="#"]')).toHaveCount(0);

  trackingStudentRequests = true;
  await continueBtn.click();

  // Direct landing on pure 1-screen pricing /student/de-xuat without intermediate /student/bat-dau stop or LearnerShell chrome
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  expect(patchActions).toContain('complete');
  await expectStandalonePreEnrollmentShell(page);

  const trialCard = page.getByTestId('trial-offer-card');
  const paidCard = page.getByTestId('recommended-paid-package-card');
  const roadmap = page.getByTestId('pce-student-roadmap');
  await expect(trialCard).toBeVisible();
  await expect(paidCard).toBeVisible();
  await expect(roadmap).toBeVisible();

  // Strictly 1 request each to pce/roadmap and first-conversation on /student/de-xuat mount
  expect(roadmapRequestsOnStudent).toBe(1);
  expect(firstConvRequestsOnStudent).toBe(1);

  // Content integrity: Preply-style teacher preview + popup booking + compact paid strip + clean Alex summary, ZERO radar/stages/eyebrow/jargon clutter
  await expect(trialCard.getByRole('heading', { name: 'Đặt buổi học thử miễn phí' })).toBeVisible();
  await expect(trialCard.getByTestId('trial-sticky-open-popup')).toBeEnabled();
  await expect(paidCard.getByText('Tiếng Anh Công Việc A2 → B1')).toBeVisible();
  await expect(paidCard.getByText(/12 buổi 1–1/)).toBeVisible();
  await expect(paidCard.getByText(/3\.600\.000/)).toBeVisible();
  await expect(paidCard.getByRole('link', { name: 'Xem gói & học phí' })).toHaveAttribute(
    'href',
    `/student/de-xuat/khoa-hoc?goi=${paidCourseId}`,
  );
  await expect(roadmap.getByText('Đề xuất AI sơ bộ · Chưa ghi danh')).toHaveCount(0);
  await expect(roadmap.getByTestId('pce-ai-evaluation-card')).toBeVisible();
  await expect(roadmap.getByTestId('pce-competency-radar')).toHaveCount(0);
  await expect(roadmap.locator('.pce-module-card')).toHaveCount(0);
  await expect(
    roadmap.getByRole('link', { name: 'Xem hồ sơ năng lực & các chặng học' }),
  ).toHaveAttribute('href', '/student/bat-dau/danh-gia');
  await expect(roadmap.getByRole('link', { name: 'Xem kết quả đánh giá' })).toHaveCount(0);

  // Standalone 2-item header navigation (zero Lộ trình pre-enrollment tab, zero LearnerShell rail/dock/tabs)
  const nav = page.getByTestId('pre-enrollment-nav');
  await expect(nav.getByRole('link')).toHaveCount(2);
  await expect(nav.getByRole('link', { name: 'Đề xuất', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Lộ trình', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Khóa học', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toHaveCount(0);

  // Minimal AccountDropdown: only Đổi mật khẩu, Giới thiệu FluentDuo, Đăng xuất; portaled content keeps zero learner shell leakage
  await expect(page).toHaveTitle('Đề xuất lộ trình · FluentDuo');
  await page
    .getByTestId('pre-enrollment-header')
    .getByRole('button', { name: /Tài khoản|Minh Học Viên/ })
    .click();
  const accountDialog = page.getByRole('dialog');
  await expect(accountDialog).toBeVisible();
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveCount(0);
  await expect(accountDialog).toHaveAttribute('data-workspace-shell', 'pre-enrollment');
  await expect(
    accountDialog.getByRole('link', { name: 'Đổi mật khẩu', exact: true }),
  ).toBeVisible();
  await expect(
    accountDialog.getByRole('link', { name: 'Giới thiệu FluentDuo', exact: true }),
  ).toBeVisible();
  await expect(accountDialog.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
  await expect(accountDialog.getByRole('link', { name: 'Thông tin học viên' })).toHaveCount(0);
  await expect(accountDialog.getByRole('link', { name: 'Tin nhắn 1-1' })).toHaveCount(0);
  await expect(accountDialog.getByRole('link', { name: 'Hỗ trợ & Yêu cầu' })).toHaveCount(0);
  await expect(accountDialog.getByRole('link', { name: 'Học phí & hoàn buổi' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Single-viewport 1-screen fit at 1440x900: entire pricing hero fits cleanly above the fold without overlap
  const roadmapBox = await roadmap.boundingBox();
  const trialBox = await trialCard.boundingBox();
  const paidBox = await paidCard.boundingBox();
  if (!roadmapBox || !trialBox || !paidBox) {
    throw new Error('Expected roadmap, trial, and paid package card bounding boxes');
  }
  expect(roadmapBox.y + roadmapBox.height).toBeLessThanOrEqual(900);
  expect(boxesOverlap(trialBox, paidBox)).toBe(false);

  const brandLogo = page.getByTestId('pre-enrollment-header').locator('.brand-link img');
  await expect(brandLogo).toHaveAttribute('src', '/brand/fluentduo-logo.svg');
  await maybePreEnrollmentScreenshot(page, 'pre-enrollment-1440-light.png', false);

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybePreEnrollmentScreenshot(page, 'pre-enrollment-1024-light.png', false);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybePreEnrollmentScreenshot(page, 'pre-enrollment-390-mobile.png', false);

  await page.setViewportSize({ width: 1440, height: 900 });

  // Toggle Dark Mode -> WCAG AA contrast, dark logo swap on /student/de-xuat
  await page.getByTestId('learner-theme-toggle').click();
  await expect(page.getByTestId('student-pre-enrollment-shell')).toHaveAttribute(
    'data-learner-theme',
    'dark',
  );
  await expect(page.locator('html')).toHaveAttribute('data-learner-theme', 'dark');
  await expect(brandLogo).toHaveAttribute('src', '/brand/fluentduo-logo-dark.svg');
  await page.mouse.move(720, 12);
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  await expect
    .poll(() =>
      paidCard
        .getByRole('link', { name: 'Xem gói & học phí' })
        .evaluate((el) => getComputedStyle(el).backgroundColor),
    )
    .toBe('rgb(24, 26, 24)');
  expect(await contrastRatio(roadmap.locator('h1'))).toBeGreaterThanOrEqual(4.5);
  expect(await contrastRatio(trialCard.locator('h2'))).toBeGreaterThanOrEqual(4.5);
  expect(await contrastRatio(paidCard.locator('h3'))).toBeGreaterThanOrEqual(4.5);
  expect(
    await contrastRatio(paidCard.getByRole('link', { name: 'Xem gói & học phí' })),
  ).toBeGreaterThanOrEqual(4.5);
  expect(await contrastRatio(roadmap.locator('.pce-ai-brief-body').first())).toBeGreaterThanOrEqual(
    4.5,
  );
  await maybePreEnrollmentScreenshot(page, 'pre-enrollment-1440-dark.png', false);

  // Zero horizontal overflow from 1440 down to 320px on /student/de-xuat
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 320, height: 760 },
  ]) {
    await page.setViewportSize(viewport);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
  }
});

test('unenrolled visits to /student/* redirect into standalone /student/de-xuat preserving params, handle trial_used, and render fallback when framework is null', async ({
  page,
}) => {
  let trialUsed = false;
  let returnNullFramework = false;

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
          stage1_framework_id: returnNullFramework ? null : frameworkId,
        },
      });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({ json: makeCatalog({ trialUsed }) });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({
        json: returnNullFramework
          ? { framework: null, modules: [], packages: [], notice: null }
          : makeSampleRoadmap(null),
      });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/student/enrollment-request') {
      return route.fulfill({ json: { course_id: null, request: null } });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({
        json: {
          items: makeTeachers().items.map((t) => ({
            ...t,
            upcoming_slots_count: 1,
            next_slot_at: new Date(Date.now() + 26 * 3_600_000).toISOString(),
          })),
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/lesson-slots') {
      const start = new Date(Date.now() + 26 * 3_600_000);
      const end = new Date(start.getTime() + 3_600_000);
      return route.fulfill({
        json: [
          {
            availability_id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc9',
            teacher_id: matchedTeacherId,
            starts_at: start.toISOString(),
            ends_at: end.toISOString(),
          },
        ],
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // Case (b): /student, /student/lich-hoc, /student/bai-tap redirect cleanly to standalone /student/de-xuat
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/student');
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expectStandalonePreEnrollmentShell(page);
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByTestId('trial-sticky-open-popup')).toBeEnabled();
  await expect(page.getByTestId('recommended-paid-package-card')).toBeVisible();
  await expect(page.getByTestId('pce-student-roadmap')).toBeVisible();
  await expect(page.getByText(/Liên hệ quản trị/)).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-student-empty-1366x650.png');

  await page.goto('/student/lich-hoc');
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expectStandalonePreEnrollmentShell(page);

  await page.goto('/student/bai-tap');
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expectStandalonePreEnrollmentShell(page);

  // Pre-enrollment /student/lo-trinh and /student/de-xuat/lo-trinh redirect cleanly to pure-pricing /student/de-xuat
  await page.goto('/student/lo-trinh');
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expectStandalonePreEnrollmentShell(page);
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByTestId('pce-student-roadmap')).toBeVisible();
  await expect(page.getByTestId('pce-competency-radar')).toHaveCount(0);

  await page.goto('/student/de-xuat/lo-trinh');
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expectStandalonePreEnrollmentShell(page);

  // Stale-while-revalidate regression: advancing past 30s TTL must never freeze on loading spinner during SPA navigation
  await page
    .getByTestId('pre-enrollment-nav')
    .getByRole('link', { name: 'Khóa học', exact: true })
    .click();
  await expect(page).toHaveURL(/\/student\/de-xuat\/khoa-hoc$/);
  await page.evaluate(() => {
    const origNow = Date.now;
    Date.now = () => origNow() + 60_000;
  });
  await page
    .getByTestId('pre-enrollment-nav')
    .getByRole('link', { name: 'Đề xuất', exact: true })
    .click();
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expect(page.getByText('Đang kiểm tra trạng thái hồ sơ học…')).toHaveCount(0);
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();

  // Deep link /student/khoa-hoc?hoc-thu=... redirects cleanly to /student/de-xuat Master–Detail trial flow (no redundant trial modal)
  await page.goto(`/student/khoa-hoc?hoc-thu=${trialCourseId}`);
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expectStandalonePreEnrollmentShell(page);
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Deep link /student/khoa-hoc?goi=... redirects to /student/de-xuat/khoa-hoc preserving paid package param
  await page.goto(`/student/khoa-hoc?goi=${paidCourseId}`);
  await expect(page).toHaveURL(/\/student\/de-xuat\/khoa-hoc$/);
  await expectStandalonePreEnrollmentShell(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByText(/Tiếng Anh Công Việc A2 → B1/)).toBeVisible();
  await page.keyboard.press('Escape');

  // Case (c): trial_used = true -> CTA switches to "Chọn gói học", and paid course with is_trial_eligible = true stays purchasable on standalone /student/de-xuat/khoa-hoc
  trialUsed = true;
  await page.goto('/student');
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Chọn gói học' })).toHaveAttribute(
    'href',
    '/student/de-xuat/khoa-hoc',
  );
  await expect(page.getByRole('link', { name: /Nhận 1 buổi học thử miễn phí/ })).toHaveCount(0);
  await expect(page.getByTestId('recommended-paid-package-card')).toBeVisible();

  await page.goto('/student/khoa-hoc');
  await expect(page).toHaveURL(/\/student\/de-xuat\/khoa-hoc$/);
  await expectStandalonePreEnrollmentShell(page);
  await expect(page.getByTestId('personalized-curriculum-card')).toHaveCount(0);
  await expect(
    page.getByText('Bạn đã sử dụng quyền lợi 1 buổi học thử 1–1 miễn phí.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByText('có 1 buổi học thử 1-1 miễn phí', { exact: false })).toHaveCount(0);
  const paidEnrollBtn = page.getByRole('button', { name: 'Đăng ký học' });
  await expect(paidEnrollBtn).toBeVisible();
  await expect(paidEnrollBtn).toBeEnabled();

  // Deep link ?hoc-thu=<free-course-id> when trial_used=true must stay on standalone catalog and NOT open checkout modal
  await page.goto(`/student/khoa-hoc?hoc-thu=${trialCourseId}`);
  await expect(page).toHaveURL(/\/student\/de-xuat\/khoa-hoc$/);
  await expect(
    page.getByText('Bạn đã sử dụng quyền lợi 1 buổi học thử 1–1 miễn phí.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Case (d): framework === null -> clean fallback card renders alongside trial offer card on /student/de-xuat
  trialUsed = false;
  returnNullFramework = true;
  await page.goto('/student');
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByTestId('pre-enrollment-roadmap-fallback')).toBeVisible();
  await expect(page.getByTestId('recommended-paid-package-card')).toBeVisible();
});

test('inline 1-step trial booking skips 0-slot teacher, recovers from 409 slot conflict, books atomically into /student, and supports zero-slot scheduling ticket + admin reply', async ({
  page,
}) => {
  const openSlotStart = new Date(Date.now() + 26 * 3_600_000);
  const openSlotEnd = new Date(openSlotStart.getTime() + 3_600_000);
  const secondSlotStart = new Date(Date.now() + 28 * 3_600_000);
  const secondSlotEnd = new Date(secondSlotStart.getTime() + 3_600_000);
  const availabilityId = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
  const bookedLessonId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';

  let mode: 'zero_slots' | 'conflict_then_book' = 'zero_slots';
  let submitAttempts = 0;
  let enrolled = false;
  const submittedPayloads: Array<Record<string, unknown>> = [];
  const createdTickets: Array<Record<string, unknown>> = [];
  const ticketId = 'ffffffff-ffff-4fff-8fff-fffffffffff1';
  let adminReplied = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation') {
      return route.fulfill({
        json: {
          available: true,
          step: 'completed',
          offer_pending: false,
          answers: { goal: 'work' },
          goal_hint: null,
          guidance: null,
          proposal: null,
          version: 2,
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
      return route.fulfill({
        json: makeCatalog({
          trialUsed: enrolled,
          trialEnrollmentId: enrolled ? trialEnrollmentId : null,
        }),
      });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: makeSampleRoadmap(enrolled ? trialEnrollmentId : null) });
    }
    if (path === '/api/v1/scheduling/limits') {
      return route.fulfill({
        json: { min_availability_ms: 3_600_000, max_range_ms: 30 * 86_400_000 },
      });
    }
    if (path === '/api/v1/teachers') {
      if (mode === 'zero_slots') {
        return route.fulfill({
          json: {
            items: makeTeachers().items.map((t) => ({
              ...t,
              upcoming_slots_count: 0,
              next_slot_at: null,
            })),
            next_cursor: null,
          },
        });
      }
      const [generalTeacher, matchedTeacher] = makeTeachers().items;
      return route.fulfill({
        json: {
          items: [
            ...(matchedTeacher
              ? [
                  {
                    ...matchedTeacher, // matchedTeacherId (Cô Hà) -> 0 slots!
                    upcoming_slots_count: 0,
                    next_slot_at: null,
                  },
                ]
              : []),
            ...(generalTeacher
              ? [
                  {
                    ...generalTeacher, // generalTeacherId (Thầy Nam) -> 2 slots!
                    upcoming_slots_count: 2,
                    next_slot_at: openSlotStart.toISOString(),
                  },
                ]
              : []),
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/lesson-slots') {
      if (mode === 'zero_slots') return route.fulfill({ json: [] });
      const teacherParam = url.searchParams.get('teacher_id');
      if (teacherParam !== generalTeacherId) return route.fulfill({ json: [] });
      const slots =
        submitAttempts >= 1
          ? [
              {
                availability_id: availabilityId,
                teacher_id: generalTeacherId,
                starts_at: secondSlotStart.toISOString(),
                ends_at: secondSlotEnd.toISOString(),
              },
            ]
          : [
              {
                availability_id: availabilityId,
                teacher_id: generalTeacherId,
                starts_at: openSlotStart.toISOString(),
                ends_at: openSlotEnd.toISOString(),
              },
              {
                availability_id: availabilityId,
                teacher_id: generalTeacherId,
                starts_at: secondSlotStart.toISOString(),
                ends_at: secondSlotEnd.toISOString(),
              },
            ];
      return route.fulfill({ json: slots });
    }
    if (path === '/api/v1/support-tickets' && req.method() === 'GET') {
      if (createdTickets.length === 0) {
        return route.fulfill({ json: { items: [], next_cursor: null } });
      }
      return route.fulfill({
        json: {
          items: [
            {
              id: ticketId,
              ticket_code: 'TKT-TRIAL01',
              requester_id: studentId,
              requester_name: studentUser.display_name,
              requester_role: 'student',
              category: 'scheduling',
              status: adminReplied ? 'in_progress' : 'open',
              priority: 'normal',
              subject: 'Hỗ trợ xếp lịch buổi học thử 1-1',
              enrollment_id: null,
              lesson_id: null,
              assigned_to: null,
              assigned_name: null,
              sla_due_at: NOW,
              resolved_at: null,
              closed_at: null,
              version: 1,
              created_at: NOW,
              updated_at: NOW,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/support-tickets' && req.method() === 'POST') {
      createdTickets.push(req.postDataJSON() as Record<string, unknown>);
      return route.fulfill({
        status: 201,
        json: {
          id: ticketId,
          ticket_code: 'TKT-TRIAL01',
          status: 'open',
          category: 'scheduling',
        },
      });
    }
    if (path === `/api/v1/support-tickets/${ticketId}` && req.method() === 'GET') {
      return route.fulfill({
        json: {
          id: ticketId,
          ticket_code: 'TKT-TRIAL01',
          requester_id: studentId,
          requester_name: studentUser.display_name,
          requester_role: 'student',
          category: 'scheduling',
          status: adminReplied ? 'in_progress' : 'open',
          priority: 'normal',
          subject: 'Hỗ trợ xếp lịch buổi học thử 1-1',
          messages: [
            {
              id: 'm1',
              author_id: studentId,
              author_name: studentUser.display_name,
              body: 'Khung giờ rảnh mong muốn cho buổi học thử 1-1: Tối thứ 3 sau 19:00',
              is_internal_note: false,
              created_at: NOW,
            },
            ...(adminReplied
              ? [
                  {
                    id: 'm2',
                    author_id: 'admin-1',
                    author_name: 'Quản trị FluentDuo',
                    body: 'Trung tâm đã mở thêm khung giờ tối mai của Thầy Nam, bạn bấm kiểm tra lại lịch nhé.',
                    is_internal_note: false,
                    created_at: NOW,
                  },
                ]
              : []),
          ],
        },
      });
    }
    if (path === '/api/v1/student/enrollment-request' && req.method() === 'POST') {
      const payload = req.postDataJSON() as Record<string, unknown>;
      submittedPayloads.push(payload);
      submitAttempts += 1;
      if (submitAttempts === 1) {
        return route.fulfill({
          status: 409,
          json: { code: 'SLOT_CONFLICT', message: 'Khung giờ này không còn trống.' },
        });
      }
      enrolled = true;
      return route.fulfill({
        status: 201,
        json: {
          id: '10101010-1010-4010-8010-101010101010',
          student_id: studentId,
          course_id: trialCourseId,
          mentor_id: generalTeacherId,
          request_kind: 'trial',
          student_name: studentUser.display_name,
          course_name: 'Học thử 1-1 miễn phí',
          mentor_name: 'Thầy Nam',
          status: 'approved',
          enrollment_id: trialEnrollmentId,
          booked_lesson_id: bookedLessonId,
          reason: null,
          version: 2,
          created_at: NOW,
        },
      });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({
        json: {
          items: enrolled
            ? [
                {
                  id: trialEnrollmentId,
                  student_id: studentId,
                  mentor_id: generalTeacherId,
                  course_id: trialCourseId,
                  course_title_snapshot: 'Học thử 1-1 miễn phí',
                  package_units_snapshot: 1,
                  agreed_price_vnd: 0,
                  onboarding_policy_snapshot: 'flexible',
                  onboarding_status: 'not_applicable',
                  status: 'active',
                  version: 1,
                  created_at: NOW,
                },
              ]
            : [],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: { totals: { available: 0, reserved: 1, consumed: 0 }, items: [], next_cursor: null },
      });
    }
    if (path === '/api/v1/lessons') {
      return route.fulfill({
        json: {
          items: enrolled
            ? [
                {
                  id: bookedLessonId,
                  enrollment_id: trialEnrollmentId,
                  teacher_id: generalTeacherId,
                  student_id: studentId,
                  availability_id: availabilityId,
                  starts_at: secondSlotStart.toISOString(),
                  ends_at: secondSlotEnd.toISOString(),
                  status: 'scheduled',
                  lesson_kind: 'regular',
                  meeting_url: 'https://meet.google.com/abc-defg-hij',
                  version: 1,
                  created_at: NOW,
                },
              ]
            : [],
          next_cursor: null,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Zero-slot escape hatch: submits scheduling ticket & renders Admin reply inline after reload
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto('/student/de-xuat');
  await expect(page.getByTestId('trial-no-slots-support')).toBeVisible();
  await page.getByLabel('Khung giờ bạn rảnh').fill('Tối thứ 3 sau 19:00');
  await page.getByRole('button', { name: 'Nhờ trung tâm xếp lịch' }).click();
  await expect(page.getByText('TKT-TRIAL01')).toBeVisible();
  expect(createdTickets).toHaveLength(1);
  expect(createdTickets[0]?.category).toBe('scheduling');

  adminReplied = true;
  await page.reload();
  await expect(page.getByTestId('trial-support-staff-reply')).toBeVisible();
  await expect(page.getByText(/Trung tâm đã mở thêm khung giờ tối mai/)).toBeVisible();

  // 2. Teacher slots open -> recheck picks bookable teacher (Thầy Nam), skips 0-slot Cô Hà
  mode = 'conflict_then_book';
  await page.getByRole('button', { name: 'Kiểm tra lại lịch trống' }).click();
  await expect(page.getByTestId(`trial-teacher-option-${generalTeacherId}`)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId(`trial-teacher-option-${matchedTeacherId}`)).toBeDisabled();

  // 3. Open booking popup -> first submit hits 409 SLOT_CONFLICT -> stays on /student/de-xuat, shows error, reloads slots
  await page.getByTestId('trial-sticky-open-popup').click();
  const popup = page.getByTestId('book-trial-slot-modal');
  await expect(popup).toBeVisible();
  await popup.getByTestId('trial-popup-confirm').click();
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expect(popup.getByText(/Khung giờ này không còn trống/)).toBeVisible();

  // 4. Retry inside popup books atomically with initial_slot and lands directly on /student
  await popup.getByTestId('trial-popup-confirm').click();
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.locator('[data-workspace-shell="learner"]')).toBeVisible();
  await expect(page.getByTestId('trial-booked-notice')).toBeVisible();
  expect(submittedPayloads).toHaveLength(2);
  expect(submittedPayloads[1]).toEqual({
    course_id: trialCourseId,
    mentor_id: generalTeacherId,
    request_kind: 'trial',
    initial_slot: {
      availability_id: availabilityId,
      starts_at: secondSlotStart.toISOString(),
    },
  });
});

test('enrolled 1-unit trial learner sees trial stepper + full 6-item nav without FirstConversationEntry leakage, while unpaid standard enrollment hides trial stepper', async ({
  page,
}) => {
  let activeMode: 'trial' | 'unpaid_paid_course' = 'trial';
  const requestedRoadmapUrls: string[] = [];
  let requestedTrialLedgerCount = 0;

  const trialEnrollment = {
    id: trialEnrollmentId,
    student_id: studentId,
    mentor_id: matchedTeacherId,
    course_id: trialCourseId,
    course_title_snapshot: 'Học thử 1-1 miễn phí',
    package_units_snapshot: 1,
    agreed_price_vnd: 0,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: NOW,
  };

  const unpaidStandardEnrollment = {
    id: unpaidEnrollmentId,
    student_id: studentId,
    mentor_id: matchedTeacherId,
    course_id: paidCourseId,
    course_title_snapshot: 'Tiếng Anh Công Việc A2 → B1',
    package_units_snapshot: 12,
    agreed_price_vnd: 3600000,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: NOW,
  };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const currentEnrollment = activeMode === 'trial' ? trialEnrollment : unpaidStandardEnrollment;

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
      return route.fulfill({ json: { items: [currentEnrollment], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/credit-ledger`) {
      requestedTrialLedgerCount += 1;
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 1, reserved: 0, consumed: 0 },
        },
      });
    }
    if (path === `/api/v1/enrollments/${unpaidEnrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 0, reserved: 0, consumed: 0 },
        },
      });
    }
    if (path === `/api/v1/enrollments/${currentEnrollment.id}/learning-plans`) {
      return route.fulfill({
        json: {
          items: [
            {
              id: '11111111-1111-4111-8111-111111111299',
              enrollment_id: currentEnrollment.id,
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
      requestedRoadmapUrls.push(url.pathname + url.search);
      return route.fulfill({ json: makeSampleRoadmap(currentEnrollment.id) });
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

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/student');
  const todayHeading = page.getByRole('heading', { level: 1, name: 'Hôm nay', exact: true });
  await expect(todayHeading).toBeVisible();
  const journeyCard = page.getByTestId('student-trial-journey');
  await expect(journeyCard).toBeVisible();
  const h1Box = await todayHeading.boundingBox();
  const journeyBox = await journeyCard.boundingBox();
  expect(h1Box && journeyBox && h1Box.y < journeyBox.y).toBe(true);
  expect(
    requestedRoadmapUrls.filter((item) => item.includes(`enrollment_id=${trialEnrollmentId}`))
      .length,
  ).toBe(1);
  expect(requestedTrialLedgerCount).toBe(1);
  await expect(journeyCard.getByText('Hành trình học thử', { exact: true })).toBeVisible();
  await expect(journeyCard.getByText('Đã học 0/1 buổi', { exact: true })).toBeVisible();
  await expect(journeyCard.locator('li[aria-current="step"]')).toContainText('Đặt buổi 1');
  await expect(
    page
      .getByTestId('student-today-roadmap-card')
      .getByText('Giáo viên đang chuẩn bị bài chặng 1. Bạn vẫn đặt lịch được.'),
  ).toBeVisible();
  await expect(page.getByText('Số buổi học', { exact: true })).toBeVisible();

  // Full 6-item enrolled rail restored & zero FirstConversationEntry banner leakage
  const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await expect(nav.getByRole('link', { name: 'Học phí', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Lịch học 1-1', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Xem kết quả đánh giá' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Xem đề xuất' })).toHaveCount(0);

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

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/student/lo-trinh');
  const scoreboard = page.getByTestId('roadmap-scoreboard');
  const stagesSection = page.getByTestId('roadmap-stages-section');
  const roadmap = page.getByTestId('pce-student-roadmap');
  await expect(scoreboard).toBeVisible();
  await expect(roadmap).toBeVisible();
  expect(
    requestedRoadmapUrls.some((item) => item.includes(`enrollment_id=${trialEnrollmentId}`)),
  ).toBe(true);
  await expect(scoreboard.getByText('Giáo viên đang xem xét', { exact: true })).toBeVisible();
  await expect(scoreboard.getByText('Dự kiến 12 tuần', { exact: true })).toBeVisible();
  await expect(stagesSection.getByText('Chặng 1', { exact: true })).toBeVisible();
  await expect(
    scoreboard.getByText(
      'Trình độ chung A2 tính trên toàn bài; từng kỹ năng có thể cao hoặc thấp hơn.',
    ),
  ).toBeVisible();
  await expect(roadmap.getByText('Bản dự phòng')).toHaveCount(0);
  await expect(roadmap.getByRole('button', { name: 'Tạo lại' })).toHaveCount(0);
  await expect(page.getByTestId('pce-ai-summary')).toHaveCount(0);
  await expect(scoreboard.getByText('Chưa đo', { exact: true }).first()).toBeVisible();
  await expect(scoreboard.getByText('Xác nhận ở buổi 1–1', { exact: true }).first()).toBeVisible();
  await page.getByTestId('roadmap-radar-toggle-btn').click();
  const radarDialog = page.getByRole('dialog', { name: 'Hồ sơ năng lực', exact: true });
  await expect(radarDialog).toBeVisible();
  await expect(
    radarDialog.getByText('Chưa đo · GV xác nhận buổi 1', { exact: true }).first(),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(radarDialog).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Tiến độ lộ trình', exact: true })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await maybeScreenshot(page, 'trial-roadmap-enrolled-1366x650.png', true);

  // Enrolled 1-unit trial student visiting /student/de-xuat* redirects cleanly to /student* in LearnerShell
  await page.goto('/student/de-xuat');
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.locator('[data-workspace-shell="learner"]')).toBeVisible();
  await expect(page.getByTestId('student-pre-enrollment-shell')).toHaveCount(0);

  await page.goto('/student/de-xuat/lo-trinh');
  await expect(page).toHaveURL(/\/student\/lo-trinh$/);
  await expect(page.locator('[data-workspace-shell="learner"]')).toBeVisible();

  await page.goto(`/student/de-xuat/khoa-hoc?goi=${paidCourseId}`);
  await expect(page).toHaveURL(/\/student\/khoa-hoc$/);
  await expect(page.locator('[data-workspace-shell="learner"]')).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  // Unpaid standard enrollment (totals 0/0/0) must NEVER falsely display "Hành trình học thử" and redirects from /student/de-xuat to /student
  activeMode = 'unpaid_paid_course';
  await page.goto('/student/de-xuat');
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.locator('[data-workspace-shell="learner"]')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Xem lộ trình' })).toHaveAttribute(
    'href',
    `/student/lo-trinh?ho-so=${unpaidEnrollmentId}`,
  );
  await expect(page.getByText('Số buổi học', { exact: true })).toBeVisible();
  await expect(page.getByTestId('student-trial-journey')).toHaveCount(0);
});

test('StudentJourneyCards waits for both shared credits and roadmap on staggered /student loads without flashing wrong subtitle or duplicating ledger fetch', async ({
  page,
}) => {
  let ledgerCalls = 0;
  const trialEnrollment = {
    id: trialEnrollmentId,
    student_id: studentId,
    mentor_id: matchedTeacherId,
    course_id: trialCourseId,
    course_title_snapshot: 'Học thử 1-1 miễn phí',
    package_units_snapshot: 1,
    agreed_price_vnd: 0,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 2,
    created_at: NOW,
  };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [trialEnrollment], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/credit-ledger`) {
      ledgerCalls += 1;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 160));
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 0, reserved: 1, consumed: 0 },
        },
      });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({
        json: makeCatalog({ trialUsed: true, trialEnrollmentId }),
      });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: makeSampleRoadmap(trialEnrollmentId) });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({ json: makeTeachers() });
    }
    if (path === '/api/v1/scheduling/limits') {
      return route.fulfill({
        json: { max_range_ms: 14 * 86_400_000, min_lead_ms: 3_600_000 },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.addInitScript(() => {
    const win = window as unknown as { __sawUnreservedFlash?: boolean };
    win.__sawUnreservedFlash = false;
    const observer = new MutationObserver(() => {
      const card = document.querySelector('[data-testid="student-today-roadmap-card"]');
      if (card?.textContent?.includes('Bạn vẫn đặt lịch được.')) {
        win.__sawUnreservedFlash = true;
      }
    });
    window.addEventListener('DOMContentLoaded', () => {
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  });

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/student');
  const roadmapCard = page.getByTestId('student-today-roadmap-card');
  await expect(roadmapCard).toBeVisible();
  await expect(roadmapCard).toContainText(
    'Đã đặt buổi học, giáo viên sẽ xác nhận trình độ và mở bài chặng 1 sau buổi này.',
  );
  const flashed = await page.evaluate(
    () => (window as unknown as { __sawUnreservedFlash?: boolean }).__sawUnreservedFlash ?? false,
  );
  expect(flashed, 'StudentJourneyCards must wait for shared credits before rendering roadmap').toBe(
    false,
  );
  expect(ledgerCalls).toBe(1);
});

test('portrait assessment completion with live AI speaking triggers refresh_proposal after complete before landing on standalone /student/de-xuat', async ({
  page,
}) => {
  let step: 'portrait' | 'completed' = 'portrait';
  let firstConvVersion = 5;
  const patchCalls: Array<{ action: unknown; version: unknown }> = [];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          mode: 'quick',
          onboarding_step: step,
          onboarding_version: firstConvVersion,
          blueprint: 'quick-check-v1',
          speaking_mode: 'live',
          speaking_prompt: 'Describe a project milestone.',
          listening: {
            audio_path: '/audio/sample.mp3',
            transcript: 'Project update.',
            questions: [],
          },
          deep_exam: null,
          session: {
            version: 3,
            listening_answers: { purpose: 'a' },
            listening_result: { gist: 2, details: 1 },
            speaking_consent: true,
            speaking_consent_mode: 'live',
            consent: true,
            consent_matches_mode: true,
            can_upload: false,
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
            started_at: NOW,
            submitted_at: NOW,
          },
        },
      });
    }
    if (path === '/api/v1/student/first-conversation' && req.method() === 'PATCH') {
      const body = req.postDataJSON() as { action?: unknown; version?: unknown };
      patchCalls.push({ action: body.action, version: body.version });
      firstConvVersion += 1;
      if (body.action === 'complete') step = 'completed';
      return route.fulfill({ status: 204, body: '' });
    }
    if (path === '/api/v1/student/first-conversation' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          available: true,
          step,
          offer_pending: step !== 'completed',
          answers: { goal: 'work', capacity: { mode: 'known', days: 3, minutes: 30 } },
          goal_hint: null,
          guidance: null,
          proposal: null,
          version: firstConvVersion,
          assessment_enabled: true,
          assessment_mode: 'quick',
          assessment_satisfied: true,
          assessment_revision: 2,
          assessment_pending: false,
          assessment_consent: true,
          stage1_framework_id: frameworkId,
        },
      });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({ json: makeCatalog({ trialUsed: false }) });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: makeSampleRoadmap(null) });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/bat-dau/danh-gia');
  await page.getByRole('button', { name: /Xem lộ trình & nhận học thử/ }).click();
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expectStandalonePreEnrollmentShell(page);
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  expect(patchCalls).toEqual([
    { action: 'complete', version: 5 },
    { action: 'refresh_proposal', version: 6 },
  ]);
});

test('V3 trial user regressions: free trial billing, early classroom wait, unified tabs, roadmap profile & exam sync, mobile nav, and catalog copy', async ({
  page,
}) => {
  const futureStart = new Date(Date.now() + 90 * 60_000).toISOString();
  const futureEnd = new Date(Date.now() + 150 * 60_000).toISOString();
  const lessonId = '00000000-0000-4000-8000-000000000777';
  const trialEnrollment = {
    id: trialEnrollmentId,
    student_id: studentId,
    mentor_id: matchedTeacherId,
    course_id: trialCourseId,
    course_title_snapshot: 'Học thử 1-1 miễn phí',
    package_units_snapshot: 1,
    agreed_price_vnd: 0,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 2,
    created_at: NOW,
  };
  const b1b2Roadmap = {
    ...makeSampleRoadmap(trialEnrollmentId),
    framework: {
      ...makeSampleRoadmap(trialEnrollmentId).framework,
      entry_cefr: 'B1',
      target_cefr: 'B2',
      learner_profile: {
        goal_synthesis: {
          primary_goal: 'work',
          focus_skills: ['speaking', 'listening'],
          weekly_days: 5,
        },
      },
      roadmap: {
        ...makeSampleRoadmap(trialEnrollmentId).framework.roadmap,
        title: 'Tiếng Anh công việc B1 → B2',
        entry_cefr: 'B1',
        target_cefr: 'B2',
        weekly_cadence: { sessions_per_week: 5, minutes_per_session: 30 },
      },
    },
  };

  let paymentQuoteCalls = 0;
  let classroomTokenCalls = 0;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [trialEnrollment], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}`) {
      return route.fulfill({ json: trialEnrollment });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/payment-order-quote`) {
      paymentQuoteCalls += 1;
      return route.fulfill({
        json: { available: false, blocked_code: 'INVALID_ORDER_AMOUNT' },
      });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 0, reserved: 1, consumed: 0 },
          detailed_totals: {
            available: 0,
            lesson_reserved: 1,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
          },
        },
      });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/credit-lots`) {
      return route.fulfill({
        json: {
          enrollment_id: trialEnrollmentId,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: {
            available: 0,
            lesson_reserved: 1,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
          },
          lots: [
            {
              id: '00000000-0000-4000-8000-000000000801',
              payment_id: '00000000-0000-4000-8000-000000000802',
              enrollment_id: trialEnrollmentId,
              total_units: 1,
              remaining_units: 1,
              held_units: 0,
              refunded_units: 0,
              expired_units: 0,
              transferred_units: 0,
              expires_at: null,
              amount_vnd: 0,
              lot_source: 'confirmed_payment',
              payment_reference: 'TRIAL-9c0c1234-5678-4abc-9def-0123456789ab',
              payment_method: 'complimentary',
              confirmation_source: 'manual_admin',
              payment_version: 1,
              created_at: NOW,
            },
          ],
        },
      });
    }
    if (path === '/api/v1/payment-records') {
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000802',
              enrollment_id: trialEnrollmentId,
              amount_vnd: 0,
              credit_units: 1,
              method: 'complimentary',
              status: 'confirmed',
              reference: 'TRIAL-9c0c1234-5678-4abc-9def-0123456789ab',
              version: 1,
              created_at: NOW,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/refund-quote`) {
      return route.fulfill({
        json: {
          enrollment_id: trialEnrollmentId,
          requested_units: 0,
          max_refundable_units: 0,
          amount_vnd: 0,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 0, lesson_reserved: 1, refund_held: 0, consumed: 0, refunded: 0 },
          allocations: [],
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}`) {
      return route.fulfill({
        json: {
          id: lessonId,
          enrollment_id: trialEnrollmentId,
          student_id: studentId,
          teacher_id: matchedTeacherId,
          availability_id: '00000000-0000-4000-8000-000000000803',
          starts_at: futureStart,
          ends_at: futureEnd,
          duration_minutes: 60,
          status: 'scheduled',
          lesson_kind: 'trial',
          meeting_url: null,
          cancellation_policy: null,
          cancellation_reason: null,
          cancelled_at: null,
          ended_at: null,
          version: 1,
          created_at: NOW,
          rescheduled_from_id: null,
          reschedule_count: 0,
          series_id: null,
          teacher_display_name: 'Cô Thu Hà',
          student_display_name: studentUser.display_name,
          course_title_snapshot: trialEnrollment.course_title_snapshot,
          has_notes: false,
          has_feedback: false,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/classroom/token`) {
      classroomTokenCalls += 1;
      return route.fulfill({ status: 409, json: { code: 'CLASSROOM_NOT_OPEN_YET' } });
    }
    if (path === `/api/v1/students/${studentId}`) {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: studentUser.display_name,
          contact: '',
          target_description: '',
          timezone: 'Asia/Ho_Chi_Minh',
          weekly_study_goal_days: 4,
          cefr_target: null,
          target_deadline: null,
          preferred_skills: [],
          version: 1,
        },
      });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: b1b2Roadmap });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({ json: makeCatalog({ trialUsed: true, trialEnrollmentId }) });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({ json: makeTeachers() });
    }
    if (path === `/api/v1/enrollments/${trialEnrollmentId}/progress`) {
      return route.fulfill({
        json: {
          rubric_version: 'internal-v1',
          baseline: null,
          latest: null,
          comparison_available: false,
          deltas: [],
          lessons: { completed: 0, no_show: 0, cancelled: 0, rescheduled: 0, scheduled: 1 },
          assignments: { assigned: 0, submitted: 0, reviewed: 0 },
        },
      });
    }
    if (path === '/api/v1/exams/student-hub') {
      return route.fulfill({
        json: {
          summary: {
            pending_assigned: 0,
            avg_percent: null,
            completed_count: 0,
            wrong_questions_total: 0,
          },
          assigned_exams: [],
          ai_exams: [],
          practice_bank: [],
          recent_attempts: [],
          kg_focus_topics: [],
        },
      });
    }
    if (path === '/api/v1/ai-consents') {
      return route.fulfill({ json: { consented: true, effective_allowed: true } });
    }
    if (path === '/api/v1/notifications/preferences') {
      return route.fulfill({
        json: {
          email_booking_enabled: true,
          email_billing_enabled: true,
          email_learning_enabled: true,
          email_marketing_enabled: false,
          version: 1,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. V3-01: /student/hoc-phi on 0 VND trial shows upgrade card, accurate FIFO lot, and masks TRIAL UUID
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/hoc-phi?ho-so=${trialEnrollmentId}`);
  await expect(page.getByTestId('trial-billing-upgrade-card')).toBeVisible();
  await expect(page.locator('.notice-error')).toHaveCount(0);
  expect(paymentQuoteCalls).toBe(0);
  const lotsCard = page.getByLabel('Gói buổi đang dùng');
  await expect(lotsCard).toContainText('Gói học thử 1-1 miễn phí');
  await expect(lotsCard).toContainText('Còn 0/1 buổi');
  await expect(lotsCard).toContainText('Đang giữ lịch: 1');
  await expect(page.locator('main')).not.toContainText('TRIAL-9c0c');

  // 2. V3-04: /student/lop-hoc/:id before scheduled start opens pre-join lobby directly for students, skips POST /classroom/token until clicking Tham gia ngay, and renders standalone without LearnerShell sidebar
  await page.goto(`/student/lop-hoc/${lessonId}?ho-so=${trialEnrollmentId}`);
  await expect(page.getByTestId('classroom-lobby')).toBeVisible();
  await expect(page.getByTestId('classroom-join-btn')).toBeVisible();
  await expect(page.getByTestId('classroom-waiting-card')).toHaveCount(0);
  expect(classroomTokenCalls).toBe(0);
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toHaveCount(0);

  // 3. V3-05 & V3-06: /student/nang-luc & /student/tien-bo use unified Learning tabs + pending copy + trial cert note
  await page.goto(`/student/nang-luc?ho-so=${trialEnrollmentId}`);
  const folderNav = page.getByRole('navigation', { name: 'Thẻ phân khu', exact: true });
  await expect(folderNav.getByRole('link')).toHaveText([
    'Tổng quan',
    'Lộ trình',
    'Bảng học',
    'Bài tập',
  ]);
  await expect(page.locator('main')).toContainText('Đang chờ giáo viên xác nhận sau buổi 1.');

  await page.goto(`/student/tien-bo?ho-so=${trialEnrollmentId}`);
  await expect(page.locator('main')).toContainText('Đang chờ giáo viên xác nhận sau buổi 1.');
  await expect(page.getByTestId('trial-certificate-note')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Mục tiêu CEFR: C1');

  // 4. V3-06 & UAT-14: /student/ho-so backfills unset target_description/cefr_target from PCE roadmap while preserving existing weekly_study_goal_days (4)
  await page.goto('/student/ho-so');
  await expect(page.locator('main')).toContainText('Tiếng Anh công việc B1 → B2');
  await expect(page.locator('main')).toContainText('B2');
  await expect(page.locator('main')).toContainText('4 ngày/tuần');

  // 5. V3-06 & V3-08: /student/de-thi & /student/de-thi/tao-de copy, B1_B2 default, sticky submit visible
  await page.goto(`/student/de-thi?ho-so=${trialEnrollmentId}`);
  await expect(page.locator('main')).toContainText('Chưa có');
  await expect(page.locator('main')).toContainText('bấm Tạo đề thi');
  await expect(page.locator('main')).not.toContainText('AI ra đề kiểm tra');

  await page.goto(`/student/de-thi/tao-de?ho-so=${trialEnrollmentId}`);
  await expect(page.getByLabel('Cấp độ')).toHaveValue('B1_B2');
  const submitBtn = page.getByRole('button', { name: 'Tạo đề thi', exact: true });
  await expect(submitBtn).toBeVisible();
  const submitBox = await submitBtn.boundingBox();
  expect(submitBox && submitBox.y + submitBox.height <= 900).toBe(true);

  // 6. V3-12: /student/khoa-hoc omits free trial subtitle when trialUsed & hides Học phí on 0 VND card
  await page.goto('/student/khoa-hoc');
  await expect(page.locator('main')).not.toContainText('đặt 1 buổi học thử 1-1 miễn phí');
  await expect(
    page.locator('main').getByRole('link', { name: 'Học phí', exact: true }),
  ).toHaveCount(0);

  // 7. V3-02 & V3-07: Mobile 390px practice sub-nav, 2-col exams tabs without clipping, and no mobile FAB
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/student/de-thi?ho-so=${trialEnrollmentId}`);
  await expect(page.getByTestId('mobile-practice-subnav')).toBeVisible();
  await expect(page.getByTestId('learner-ai-fab')).toHaveCount(0);
  await expect(page.getByTestId('learner-ai-toggle')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Lịch sử/ })).toBeVisible();
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(mobileOverflow).toBe(false);
});

test('in-shell /student/de-xuat/giao-vien/:id renders Brand Orange 2-column sticky detail, selects 7-col slot, and books trial directly without leaving student shell', async ({
  page,
}) => {
  let enrolled = false;
  const bookedPayloads: Array<Record<string, unknown>> = [];
  const slotAStart = new Date(Date.now() + 28 * 3_600_000);
  const slotAEnd = new Date(slotAStart.getTime() + 3_600_000);
  const slotBStart = new Date(Date.now() + 52 * 3_600_000);
  const slotBEnd = new Date(slotBStart.getTime() + 3_600_000);
  const slotBId = '00000000-0000-4000-8000-000000000899';

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/enrollments') {
      return route.fulfill({
        json: {
          items: enrolled
            ? [
                {
                  id: '00000000-0000-4000-8000-000000000777',
                  student_id: studentId,
                  mentor_id: matchedTeacherId,
                  course_id: trialCourseId,
                  course_title_snapshot: 'Học thử 1-1 miễn phí',
                  package_units_snapshot: 1,
                  agreed_price_vnd: 0,
                  onboarding_policy_snapshot: 'flexible',
                  onboarding_status: 'not_applicable',
                  status: 'active',
                  version: 1,
                  created_at: '2026-10-01T00:00:00Z',
                  student_display_name: studentUser.display_name,
                  mentor_display_name: 'Cô Lan Anh',
                },
              ]
            : [],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/student/first-conversation') {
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
            reason: 'Đề xuất theo đầu vào.',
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
      return route.fulfill({ json: makeCatalog({ trialUsed: false }) });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: makeSampleRoadmap(null) });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({ json: makeTeachers() });
    }
    if (path === `/api/v1/public/teachers/${matchedTeacherId}`) {
      return route.fulfill({
        json: {
          id: matchedTeacherId,
          display_name: 'Cô Lan Anh',
          headline: 'Giảng viên Business English & A2–B2',
          bio: '7 năm hướng dẫn giao tiếp công việc 1–1 thực chiến.',
          specialties: 'Tiếng Anh công việc, Phỏng vấn, Giao tiếp',
          experience_years: 7,
          languages: ['vi', 'en'],
          certifications: [{ title: 'CELTA', issuer: 'Cambridge', year: 2021 }, 'IELTS 8.5'],
          intro_video_url: null,
          avatar_url: null,
          timezone: 'Asia/Ho_Chi_Minh',
          avg_rating: 4.9,
          review_count: 2,
          created_at: '2026-10-01T00:00:00Z',
        },
      });
    }
    if (path === `/api/v1/public/teachers/${matchedTeacherId}/reviews`) {
      return route.fulfill({
        json: {
          items: [
            {
              id: 'rev-1',
              reviewer_name: 'Học viên A',
              satisfaction: 5,
              content_fit: 5,
              comment: 'Cô sửa phát âm rất rõ và bám sát tình huống công việc.',
              created_at: '2026-12-01T00:00:00Z',
            },
          ],
          next_cursor: null,
          avg_rating: 4.9,
          review_count: 2,
        },
      });
    }
    if (path === '/api/v1/lesson-slots') {
      return route.fulfill({
        json: [
          {
            availability_id: slotId,
            teacher_id: matchedTeacherId,
            starts_at: slotAStart.toISOString(),
            ends_at: slotAEnd.toISOString(),
          },
          {
            availability_id: slotBId,
            teacher_id: matchedTeacherId,
            starts_at: slotBStart.toISOString(),
            ends_at: slotBEnd.toISOString(),
          },
        ],
      });
    }
    if (path === '/api/v1/student/enrollment-request' && req.method() === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      bookedPayloads.push(body);
      enrolled = true;
      return route.fulfill({
        status: 201,
        json: {
          id: '00000000-0000-4000-8000-000000000778',
          enrollment_id: '00000000-0000-4000-8000-000000000777',
          booked_lesson_id: '00000000-0000-4000-8000-000000000779',
          request_kind: 'trial',
          status: 'approved',
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/de-xuat');
  await expectStandalonePreEnrollmentShell(page);

  // Confirm Brand Orange primary token (no green/teal) and ZERO duplicate inline slot grid on sticky panel
  await expect(page.getByTestId('trial-slot-option')).toHaveCount(0);
  const primaryBg = await page.getByTestId('trial-sticky-open-popup').evaluate((el) => {
    return getComputedStyle(el).backgroundColor;
  });
  expect(primaryBg).toBe('rgb(194, 65, 12)');

  // Click "Đặt lịch học thử" on teacher card -> opens Preply-style Brand Orange popup with week stepper & Sáng/Chiều/Tối slots
  await page.getByTestId(`trial-teacher-book-btn-${matchedTeacherId}`).click();
  const popup = page.getByTestId('book-trial-slot-modal');
  await expect(popup).toBeVisible();
  await expect(popup.getByTestId('trial-popup-week-range')).toBeVisible();
  await expect(popup.getByTestId('trial-popup-slot-groups')).toBeVisible();
  const popupConfirmBg = await popup.getByTestId('trial-popup-confirm').evaluate((el) => {
    return getComputedStyle(el).backgroundColor;
  });
  expect(popupConfirmBg).toBe('rgb(194, 65, 12)');
  await popup.getByRole('button', { name: 'Đóng' }).click();
  await expect(popup).toHaveCount(0);

  // Click Xem hồ sơ chi tiết -> stays inside student pre-enrollment shell at /student/de-xuat/giao-vien/:id
  await page.getByTestId('trial-sticky-view-profile').click();
  await expect(page).toHaveURL(new RegExp(`/student/de-xuat/giao-vien/${matchedTeacherId}$`));
  await expectStandalonePreEnrollmentShell(page);
  await expect(page.getByTestId('student-teacher-detail-page')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Cô Lan Anh' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Đăng ký học' })).toHaveCount(0);
  await expect(page.getByTestId('student-detail-schedule-grid')).toBeVisible();
  await expect(page.getByTestId('student-teacher-detail-certifications')).toContainText('CELTA');
  await expect(page.getByTestId('student-teacher-detail-specialties')).toContainText(
    'Tiếng Anh công việc',
  );

  // Sticky card has ONE Brand Orange CTA (no stale inline slot box / duplicate submit button)
  await expect(page.getByTestId('student-detail-book-trial')).toHaveCount(0);
  const detailPopupBtnBg = await page
    .getByTestId('student-detail-open-popup')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(detailPopupBtnBg).toBe('rgb(194, 65, 12)');

  // Clicking a slot in the 7-col grid opens BookTrialSlotModal pre-selected to that slot, then confirms
  const slotButtons = page.getByTestId('student-detail-schedule-slot');
  await expect(slotButtons).toHaveCount(2);
  await slotButtons.nth(1).click();
  await expect(popup).toBeVisible();
  await popup.getByTestId('trial-popup-confirm').click();

  await expect(page).toHaveURL(/\/student$/);
  expect(bookedPayloads).toEqual([
    {
      course_id: trialCourseId,
      mentor_id: matchedTeacherId,
      request_kind: 'trial',
      initial_slot: {
        availability_id: slotBId,
        starts_at: slotBStart.toISOString(),
      },
    },
  ]);
});

test('studentCanBookDirect with provisional roadmap keeps trial and paid routes available', async ({
  page,
}) => {
  const roadmap = makeSampleRoadmap();
  const first = roadmap.framework.roadmap.module_outlines[0];
  if (!first) throw Error('Missing fixture module');
  first.topics = ['warm-up'];
  roadmap.framework.learner_profile.weak_topics = ['warm-up'];
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice(7);
    if (path === '/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/student/first-conversation')
      return route.fulfill({
        json: {
          available: true,
          step: 'completed',
          offer_pending: false,
          answers: { goal: 'work' },
          version: 5,
          assessment_enabled: true,
          assessment_revision: 1,
          assessment_satisfied: true,
        },
      });
    if (path === '/student/pce/roadmap') return route.fulfill({ json: roadmap });
    if (path === '/student/catalog') return route.fulfill({ json: makeCatalog() });
    if (path === '/teachers') return route.fulfill({ json: makeTeachers() });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto('/student/de-xuat');
  await expect(page.getByTestId('trial-sticky-open-popup')).toBeEnabled();
  const guidance = page.getByText(/buổi chính thức đầu tiên/);
  if (process.env.PLACEMENT_TEST_BUILD === 'true') await expect(guidance).toBeVisible();
  else await expect(guidance).toHaveCount(0);
  const link = page.getByRole('link', { name: 'Xem gói & học phí' });
  await expect(link).toHaveAttribute('href', `/student/de-xuat/khoa-hoc?goi=${paidCourseId}`);
  await link.click();
  // The catalog consumes the query parameter as soon as it opens the package.
  await expect(page).toHaveURL(/\/student\/de-xuat\/khoa-hoc$/);
  await expect(page.getByRole('dialog').getByText(/Tiếng Anh Công Việc A2 → B1/)).toBeVisible();
});
