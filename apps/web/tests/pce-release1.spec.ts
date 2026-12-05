import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const NOW = '2026-12-04T10:00:00.000Z';
const adminId = '00000000-0000-4000-8000-000000000901';
const studentId = '00000000-0000-4000-8000-000000000902';
const teacherId = '00000000-0000-4000-8000-000000000903';
const courseId = '00000000-0000-4000-8000-000000000904';
const enrollmentId = '00000000-0000-4000-8000-000000000905';
const frameworkId = '00000000-0000-4000-8000-000000000906';
const module1Id = '00000000-0000-4000-8000-000000000907';
const module2Id = '00000000-0000-4000-8000-000000000908';
const lesson1Id = '00000000-0000-4000-8000-000000000909';
const lesson2Id = '00000000-0000-4000-8000-000000000910';
const packageApprovedId = '00000000-0000-4000-8000-000000000911';
const packagePendingId = '00000000-0000-4000-8000-000000000912';
const audioAssetId = '00000000-0000-4000-8000-000000000913';
const pdfAssetId = '00000000-0000-4000-8000-000000000914';
const syncedPlanId = '00000000-0000-4000-8000-000000000915';

const EXACT_STAGE1_DISCLAIMER = 'Đề xuất AI sơ bộ — giáo viên xác nhận khi ghi danh';

const adminUser: User = {
  id: adminId,
  display_name: 'Quản trị FluentDuo',
  email: 'admin-pce@example.invalid',
  roles: ['admin'],
  permissions: [...ADMIN_PERMISSIONS],
  admin_roles: [
    { id: '00000000-0000-4000-8000-000000000099', slug: 'super_admin', name: 'Super Admin' },
  ],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: NOW,
};

const studentUser: User = {
  id: studentId,
  display_name: 'Minh Học Viên',
  email: 'student-pce@example.invalid',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: NOW,
};

const teacherUser: User = {
  id: teacherId,
  display_name: 'Cô Lan',
  email: 'teacher-pce@example.invalid',
  roles: ['teacher'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: NOW,
};

const PASSING_VALIDATION = {
  passed: true,
  validated_at: NOW,
  axes: {
    difficulty: { passed: true, score: 100, notes: ['CEFR B1 khớp mục tiêu i+1'], issues: [] },
    accuracy: {
      passed: true,
      score: 100,
      notes: ['Cấu trúc mục tiêu và bài học đầy đủ'],
      issues: [],
    },
    copyright: { passed: true, score: 100, notes: ['Nguồn CC-BY-4.0 đã kiểm duyệt'], issues: [] },
    rubric: { passed: true, score: 100, notes: ['Tiêu chí đánh giá rõ ràng'], issues: [] },
  },
  issues: [],
};

const screenshotDir = process.env.PCE_SCREENSHOT_DIR;

async function captureViewportScreenshot(page: Page, filename: string) {
  if (!screenshotDir) return;
  await page.screenshot({ path: join(screenshotDir, filename), fullPage: false });
}

async function expectZeroHorizontalOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}

async function countNavyElements(page: Page, selector: string): Promise<number> {
  return page.evaluate((sel) => {
    const nodes = Array.from(document.querySelectorAll(sel));
    return nodes.filter((el) => {
      const style = getComputedStyle(el);
      return (
        style.color.includes('13, 28, 77') ||
        style.backgroundColor.includes('13, 28, 77') ||
        style.borderTopColor.includes('13, 28, 77') ||
        style.borderBottomColor.includes('13, 28, 77')
      );
    }).length;
  }, selector);
}

test('Flow A: student completes interview, validates policy_skip, sees Stage 1 minimal 2x2 AI Roadmap with disclaimer, and zero Navy in .aw-shell', async ({
  page,
}) => {
  type Step =
    'goal' | 'scenario' | 'time' | 'deadline' | 'barrier' | 'portrait' | 'proposal' | 'completed';
  let step: Step = 'goal';
  let version = 1;
  let assessmentMode: 'full' | 'quick' | 'policy_skip' = 'full';
  let policySkipReason: string | null = null;
  let assessmentSatisfied = false;
  let stage1FrameworkId: string | null = null;
  let selectModePayload: Record<string, unknown> | null = null;

  const answers: Record<string, unknown> = {};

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
          answers,
          goal_hint: null,
          guidance:
            answers.goal === 'work'
              ? {
                  suggested: 'present',
                  sample: {
                    english: 'Let me walk you through the quarterly results.',
                    vietnamese: 'Để mình đi qua kết quả quý này.',
                  },
                  scenarios: [
                    {
                      id: 'present',
                      label: 'Thuyết trình',
                      sample: {
                        english: 'Let me walk you through what we found.',
                        vietnamese: 'Để mình đi qua các phát hiện chính.',
                      },
                    },
                    {
                      id: 'meetings',
                      label: 'Họp nhóm',
                      sample: {
                        english: 'Here is our weekly update on the release.',
                        vietnamese: 'Đây là cập nhật tuần này về bản phát hành.',
                      },
                    },
                  ],
                }
              : null,
          proposal:
            step === 'proposal' || step === 'completed'
              ? {
                  headline: 'Tuần đầu của bạn',
                  reason: 'Ưu tiên phản xạ thuyết trình và cập nhật dự án theo mục tiêu công việc.',
                  basis: {
                    mode: 'rule_based',
                    assessment_revision: 0,
                  },
                  activities: [
                    {
                      title: 'Mở phần kết quả khi thuyết trình',
                      minutes: 15,
                      instruction: 'Luyện 3 câu mở đầu ngắn gọn cho buổi cập nhật dự án.',
                    },
                  ],
                }
              : null,
          version,
          assessment_enabled: true,
          assessment_mode: assessmentMode,
          policy_skip_reason: policySkipReason,
          assessment_revision: 0,
          assessment_pending: false,
          assessment_consent: false,
          assessment_satisfied: assessmentSatisfied,
          stage1_framework_id: stage1FrameworkId,
          ai_profile_summary:
            step === 'proposal' || step === 'completed'
              ? {
                  headline: 'Đầu vào B1 từ IELTS 6.5 — ưu tiên thuyết trình.',
                  goals: ['Thuyết trình dự án rõ ý'],
                  barriers: ['Tìm từ chuyên ngành khi nói'],
                  recommended_mode: 'policy_skip',
                }
              : null,
        },
      });
    }

    if (path === '/api/v1/student/first-conversation' && req.method() === 'PATCH') {
      const body = req.postDataJSON() as Record<string, unknown>;
      version += 1;
      if (body.action === 'answer') {
        const ans = body.answer as Record<string, unknown>;
        if (ans.step === 'goal') {
          answers.goal = ans.goal;
          step = 'scenario';
        } else if (ans.step === 'scenario') {
          answers.scenario_choice = ans.scenario_choice;
          answers.scenario = ans.scenario;
          step = 'time';
        } else if (ans.step === 'time') {
          answers.capacity = ans.capacity;
          step = 'deadline';
        } else if (ans.step === 'deadline') {
          answers.deadline = ans.deadline;
          step = 'barrier';
        } else if (ans.step === 'barrier') {
          answers.barrier = ans.barrier;
          step = 'portrait';
        }
      } else if (body.action === 'select_assessment_mode') {
        selectModePayload = body;
        assessmentMode = body.mode as 'full' | 'quick' | 'policy_skip';
        if (assessmentMode === 'policy_skip') {
          policySkipReason = String(body.skip_reason ?? '');
          assessmentSatisfied = true;
          stage1FrameworkId = frameworkId;
          step = 'proposal';
        }
      } else if (body.action === 'complete') {
        step = 'completed';
      }
      return route.fulfill({ status: 204 });
    }

    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          mode: 'deep',
          onboarding_step: 'portrait',
          onboarding_version: version,
          blueprint: 'deep-placement-v1',
          speaking_mode: 'unavailable',
          speaking_prompt: 'Tell a coworker about a recent project update.',
          listening: null,
          deep_exam: null,
          session: null,
        },
      });
    }

    if (path === '/api/v1/student/pce/roadmap' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          framework: {
            id: frameworkId,
            student_id: studentId,
            enrollment_id: null,
            assessment_mode: 'policy_skip',
            status: 'draft_preview',
            entry_cefr: 'B1',
            target_cefr: 'B2',
            provenance: 'ai_live',
            approved_by: null,
            approved_at: null,
            version: 1,
            created_at: NOW,
            updated_at: NOW,
            validation_report: PASSING_VALIDATION,
            learner_profile: {
              entry_cefr: 'B1',
              target_cefr: 'B2',
              strengths: ['Đọc tài liệu kỹ thuật', 'Viết email ngắn'],
              priority_gaps: [
                {
                  id: 'gap-speaking',
                  skill: 'speaking',
                  topic: 'presentations',
                  label: 'Phản xạ thuyết trình',
                  severity: 'high',
                  score: 58,
                },
                {
                  id: 'gap-listening',
                  skill: 'listening',
                  topic: 'qa',
                  label: 'Nghe hỏi đáp nhanh',
                  severity: 'medium',
                  score: 64,
                },
              ],
              weak_topics: ['presentations'],
              evidence_summary: 'Miễn đánh giá theo chứng chỉ IELTS 6.5.',
              goal_synthesis: {
                primary_goal: 'work',
                focus_skills: ['speaking', 'listening'],
                weekly_minutes: 90,
                weekly_days: 3,
                session_minutes: 30,
              },
            },
            roadmap: {
              title: 'Thuyết trình công việc B1 → B2',
              summary: 'Củng cố từ vựng báo cáo và phản xạ trình bày trước nhóm.',
              entry_cefr: 'B1',
              target_cefr: 'B2',
              total_weeks: 8,
              weekly_cadence: {
                sessions_per_week: 2,
                minutes_per_session: 45,
                self_study_minutes_per_week: 90,
              },
              module_outlines: [
                {
                  module_index: 1,
                  title: 'Module 1 · Mở đầu thuyết trình',
                  target_cefr: 'B1',
                  learning_objectives: ['Mở đầu báo cáo trong 60 giây', 'Nêu 3 ý chính mạch lạc'],
                  topics: ['presentations'],
                  focus_skills: ['speaking', 'listening'],
                  estimated_lessons: 4,
                },
                {
                  module_index: 2,
                  title: 'Trình bày số liệu dự án',
                  target_cefr: 'B2',
                  learning_objectives: ['So sánh xu hướng tăng giảm', 'Nhấn mạnh điểm nghẽn chính'],
                  topics: ['metrics'],
                  focus_skills: ['speaking', 'reading'],
                  estimated_lessons: 4,
                },
                {
                  module_index: 3,
                  title: 'Xử lý câu hỏi phản biện',
                  target_cefr: 'B2',
                  learning_objectives: ['Nghe ý chính câu hỏi khó', 'Trả lời theo cấu trúc 3 bước'],
                  topics: ['qa'],
                  focus_skills: ['listening', 'speaking'],
                  estimated_lessons: 4,
                },
                {
                  module_index: 4,
                  title: 'Tổng kết & đề xuất hành động',
                  target_cefr: 'B2',
                  learning_objectives: ['Chốt đầu việc sau cuộc họp', 'Tóm tắt quyết định rõ ràng'],
                  topics: ['wrap-up'],
                  focus_skills: ['speaking', 'writing'],
                  estimated_lessons: 4,
                },
              ],
              disclaimer: EXACT_STAGE1_DISCLAIMER,
            },
          },
          modules: [],
          packages: [],
          notice: EXACT_STAGE1_DISCLAIMER,
        },
      });
    }

    if (path === '/api/v1/student/first-purchase') {
      return route.fulfill({ json: { request: null, paid: false } });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student/bat-dau');

  // Complete 5-question interview
  await page.getByRole('radio', { name: 'Công việc' }).check();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();

  await page.getByRole('radio', { name: 'Thuyết trình' }).check();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();

  await page.getByRole('radio', { name: 'Mình biết thời gian rảnh' }).check();
  await page.getByLabel('Số ngày mỗi tuần').selectOption('3');
  await page.getByLabel('Số phút mỗi ngày').selectOption('30');
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();

  await page.getByRole('radio', { name: 'Trong 7 ngày tới' }).check();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();

  await page.getByRole('radio', { name: 'Biết ý nhưng khó tìm từ' }).check();
  await page.getByRole('button', { name: 'Xem tóm tắt', exact: true }).click();

  // Verify compact 3-mode assessment selector at portrait step
  const modeSelector = page.getByTestId('pce-assessment-mode-selector');
  await expect(modeSelector).toBeVisible();
  await expect(modeSelector.getByText('Full 7-Part', { exact: true })).toBeVisible();
  await expect(modeSelector.getByText('40 câu, ~25 phút')).toBeVisible();
  await expect(modeSelector.getByText('Quick', { exact: true })).toBeVisible();
  await expect(modeSelector.getByText('4 câu, ~3 phút')).toBeVisible();
  await expect(modeSelector.getByText('Bỏ qua theo chính sách', { exact: true })).toBeVisible();
  await expect(modeSelector.getByText('Có chứng chỉ', { exact: true })).toBeVisible();

  // Verify zero Navy #0D1C4D inside .aw-shell on assessment entry route before choosing policy_skip
  await page.goto('/student/bat-dau/danh-gia');
  await expect(page.locator('.aw-shell')).toBeVisible();
  expect(await countNavyElements(page, '.aw-shell, .aw-shell *')).toBe(0);

  // Return to portrait step and test policy_skip validation + submission
  await page.goto('/student/bat-dau');
  await page.getByRole('radio', { name: /Bỏ qua theo chính sách/ }).check();

  // Short reason triggers client-side validation without calling PATCH
  await page.getByLabel('Lý do miễn *').fill('ngắn');
  await page.getByRole('button', { name: /Xác nhận miễn đánh giá/ }).click();
  await expect(page.getByRole('alert')).toHaveText('Nhập lý do tối thiểu 8 ký tự.');
  expect(selectModePayload).toBeNull();

  // Valid certificate + reason succeeds
  await page.getByLabel('Chứng chỉ', { exact: true }).fill('IELTS 6.5');
  await page.getByLabel('Lý do miễn *').fill('Đã có chứng chỉ IELTS 6.5 thi tháng 06/2026');
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="pce-assessment-mode-selector"]');
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - 84;
      window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    }
  });
  await captureViewportScreenshot(page, 'pce-v2-onboarding-3mode-1366x650.png');
  await page.getByRole('button', { name: /Xác nhận miễn đánh giá/ }).click();

  // Lands on Stage 1 minimal 2x2 AI Roadmap preview with exact disclaimer
  await expect
    .poll(() => selectModePayload)
    .toMatchObject({
      action: 'select_assessment_mode',
      mode: 'policy_skip',
      skip_reason: 'Đã có chứng chỉ IELTS 6.5 thi tháng 06/2026',
      declared_certificate: 'IELTS 6.5',
    });

  const roadmapSection = page.getByTestId('pce-student-roadmap');
  await expect(roadmapSection).toBeVisible();
  await expect(roadmapSection.getByTestId('pce-competency-radar')).toBeVisible();
  await expect(roadmapSection.locator('svg.pce-radar-svg polygon.pce-radar-actual')).toBeVisible();
  await expect(roadmapSection.getByText('B1 → B2', { exact: true }).first()).toBeVisible();
  await expect(roadmapSection.getByText('Dự kiến 8 tuần', { exact: true })).toBeVisible();
  await expect(roadmapSection.getByText('2 buổi/tuần', { exact: true })).toBeVisible();
  await expect(roadmapSection.getByText('Giáo viên đang xem xét', { exact: true })).toBeVisible();
  await expect(roadmapSection.getByText('Điểm mạnh', { exact: true })).toBeVisible();
  await expect(roadmapSection.getByText('Ưu tiên', { exact: true })).toBeVisible();
  // Redundant legacy prose activities list must NOT duplicate the PCE roadmap
  await expect(page.getByRole('list', { name: 'Hoạt động được đề xuất' })).toHaveCount(0);

  // Verify 2x2 visual module grid & defensive stripping of duplicate "Module 1 ·" prefix
  const moduleGrid = roadmapSection.getByRole('list', { name: 'Các chặng của lộ trình' });
  await expect(moduleGrid.locator('.pce-module-card')).toHaveCount(4);
  await expect(moduleGrid.getByText('Chặng 1', { exact: true })).toBeVisible();
  await expect(moduleGrid.getByText('Mở đầu thuyết trình', { exact: true })).toBeVisible();
  await expect(moduleGrid).not.toContainText('Module 1 ·');
  await expect(roadmapSection.getByText(EXACT_STAGE1_DISCLAIMER, { exact: true })).toBeVisible();

  await expectZeroHorizontalOverflow(page);
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="pce-student-roadmap"]');
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    }
  });
  await captureViewportScreenshot(page, 'pce-v2-stage1-roadmap-2x2-1366x650.png');

  // Complete onboarding -> /student unlocks without redirect loop
  await page.getByRole('button', { name: /Vào không gian học/ }).click();
  await expect(page).toHaveURL(/\/student$/);
});

test('Flow B: student /student/lo-trinh shows Stage 1 minimal 2x2 preview, approved M1 lessons, R2 audio/PDF streams, hides pending_review drafts, and stays overflow-free', async ({
  page,
}) => {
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

  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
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
          totals: { available: 10, reserved: 0, consumed: 2, total: 12 },
          detailed_totals: {
            available: 10,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 2,
            refunded: 0,
            total: 12,
          },
          items: [],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/learning-plans`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/assessments`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/reassessment-checkpoints`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({
        json: {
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
            validation_report: PASSING_VALIDATION,
            learner_profile: {
              entry_cefr: 'A2',
              target_cefr: 'B1',
              strengths: ['Đọc hiểu email ngắn'],
              priority_gaps: [
                {
                  id: 'gap-1',
                  skill: 'listening',
                  topic: 'meetings',
                  label: 'Nghe nắm ý chính cuộc họp',
                  severity: 'high',
                  score: 48,
                },
              ],
              weak_topics: ['meetings'],
              evidence_summary: 'Hoàn thành đánh giá đầu vào 7 Part.',
            },
            roadmap: {
              title: 'Giao tiếp công việc A2 → B1',
              summary: 'Tăng phản xạ nghe hiểu cuộc họp và cập nhật tiến độ ngắn gọn.',
              entry_cefr: 'A2',
              target_cefr: 'B1',
              total_weeks: 10,
              weekly_cadence: {
                sessions_per_week: 2,
                minutes_per_session: 60,
                self_study_minutes_per_week: 90,
              },
              module_outlines: [
                {
                  module_index: 1,
                  title: 'Báo cáo tiến độ & họp công việc',
                  target_cefr: 'B1',
                  learning_objectives: ['Nghe mốc thời gian cuộc họp', 'Cập nhật dự án 3 bước'],
                  topics: ['meetings', 'status-update'],
                  focus_skills: ['listening', 'speaking'],
                  estimated_lessons: 4,
                },
                {
                  module_index: 2,
                  title: 'Trao đổi email & lịch hẹn',
                  target_cefr: 'B1',
                  learning_objectives: ['Chốt lịch họp qua email', 'Xác nhận đầu việc ngắn gọn'],
                  topics: ['email', 'scheduling'],
                  focus_skills: ['writing', 'reading'],
                  estimated_lessons: 4,
                },
              ],
              disclaimer: EXACT_STAGE1_DISCLAIMER,
            },
          },
          modules: [
            {
              id: module1Id,
              framework_id: frameworkId,
              module_index: 1,
              title: 'Module 1: Báo cáo tiến độ & họp công việc',
              target_cefr: 'B1',
              learning_objectives: [
                'Nghe bắt từ khóa mốc thời gian trong cuộc họp',
                'Trình bày cập nhật tiến độ dự án theo 3 ý',
              ],
              topics: ['meetings', 'status-update'],
              status: 'approved',
              synced_plan_id: syncedPlanId,
              approved_by: teacherId,
              approved_at: NOW,
              version: 2,
              created_at: NOW,
              updated_at: NOW,
              lessons: [
                {
                  id: lesson1Id,
                  lesson_index: 1,
                  booked_lesson_id: null,
                  title: 'Họp cập nhật đầu tuần',
                  plan: {
                    duration_minutes: 60,
                    learning_objectives: ['Mở đầu phần báo cáo bằng 2 câu rõ ý'],
                  },
                  status: 'approved',
                  created_at: NOW,
                  updated_at: NOW,
                },
                {
                  id: lesson2Id,
                  lesson_index: 2,
                  booked_lesson_id: null,
                  title: 'Xử lý câu hỏi về tiến độ',
                  plan: {
                    duration_minutes: 60,
                    learning_objectives: ['Trả lời ngắn gọn nguyên nhân và phương án xử lý'],
                  },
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
              title: 'Bản nháp Module 2 chưa duyệt — KHÔNG HIỂN THỊ',
              target_cefr: 'B1',
              learning_objectives: ['Nội dung chờ giáo viên kiểm duyệt'],
              topics: ['internal-draft'],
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
          packages: [
            {
              id: packageApprovedId,
              student_id: studentId,
              enrollment_id: enrollmentId,
              framework_id: frameworkId,
              module_id: module1Id,
              lesson_id: null,
              stage: 'stage_2_module',
              package_type: 'audio_dialogue',
              title: 'Học liệu nghe & phiếu mẫu cuộc họp',
              content: {},
              provenance: 'hybrid',
              validation_report: PASSING_VALIDATION,
              review_status: 'approved',
              reviewed_by: teacherId,
              review_note: null,
              reviewed_at: NOW,
              version: 1,
              created_at: NOW,
              updated_at: NOW,
              items: [
                {
                  id: '00000000-0000-4000-8000-000000000921',
                  content_index_id: audioAssetId,
                  item_order: 0,
                  item_kind: 'audio_dialogue',
                  source_origin: 'retrieved',
                  title: 'Hội thoại họp dự án B1 (WAV)',
                  source_kind: 'r2_asset',
                  cefr_level: 'B1',
                  license: 'CC-BY-4.0',
                  mime_type: 'audio/wav',
                  stream_url: `/api/v1/pce/content-assets/${audioAssetId}/stream`,
                  payload: {},
                },
                {
                  id: '00000000-0000-4000-8000-000000000922',
                  content_index_id: pdfAssetId,
                  item_order: 1,
                  item_kind: 'reading',
                  source_origin: 'retrieved',
                  title: 'Phiếu mẫu câu cập nhật dự án (PDF)',
                  source_kind: 'r2_asset',
                  cefr_level: 'B1',
                  license: 'FluentDuo-Internal',
                  mime_type: 'application/pdf',
                  stream_url: `/api/v1/pce/content-assets/${pdfAssetId}/stream`,
                  payload: {},
                },
              ],
            },
            {
              id: packagePendingId,
              student_id: studentId,
              enrollment_id: enrollmentId,
              framework_id: frameworkId,
              module_id: module2Id,
              lesson_id: null,
              stage: 'stage_2_module',
              package_type: 'reading',
              title: 'Gói học liệu nháp chưa duyệt — KHÔNG HIỂN THỊ',
              content: {},
              provenance: 'hybrid',
              validation_report: PASSING_VALIDATION,
              review_status: 'pending_review',
              reviewed_by: null,
              review_note: null,
              reviewed_at: null,
              version: 1,
              created_at: NOW,
              updated_at: NOW,
              items: [],
            },
          ],
          notice: EXACT_STAGE1_DISCLAIMER,
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student/lo-trinh');

  const roadmap = page.getByTestId('pce-student-roadmap');
  await expect(roadmap).toBeVisible();
  await expect(roadmap.getByText('A2 → B1', { exact: true })).toBeVisible();
  await expect(roadmap.getByText('Giáo viên đang xem xét', { exact: true })).toBeVisible();
  await expect(roadmap.getByText(EXACT_STAGE1_DISCLAIMER, { exact: true })).toBeVisible();

  // Approved Chặng 1 (stripped of duplicate "Module 1:" prefix) + lessons + R2 retrieved materials
  await expect(roadmap.locator('.pce-module-code', { hasText: 'Chặng 1' }).first()).toBeVisible();
  await expect(
    roadmap.getByRole('heading', { name: 'Báo cáo tiến độ & họp công việc', exact: true }),
  ).toBeVisible();
  await expect(roadmap.getByText('Giáo viên đã duyệt', { exact: true })).toBeVisible();
  await expect(roadmap.getByText('Buổi 1: Họp cập nhật đầu tuần')).toBeVisible();
  await expect(roadmap.getByText('Buổi 2: Xử lý câu hỏi về tiến độ')).toBeVisible();
  await expect(roadmap.getByText('Kho R2 + AI', { exact: true })).toHaveCount(0);

  const audioEl = roadmap.locator('audio.pce-asset-audio');
  await expect(audioEl).toHaveCount(1);
  await expect(audioEl).toHaveAttribute('src', `/api/v1/pce/content-assets/${audioAssetId}/stream`);
  const pdfLink = roadmap.getByRole('link', { name: /Mở PDF/ });
  await expect(pdfLink).toHaveAttribute('href', `/api/v1/pce/content-assets/${pdfAssetId}/stream`);

  // pending_review Stage 2 drafts MUST NOT be shown to student
  await expect(page.getByText('Bản nháp Module 2 chưa duyệt — KHÔNG HIỂN THỊ')).toHaveCount(0);
  await expect(page.getByText('Gói học liệu nháp chưa duyệt — KHÔNG HIỂN THỊ')).toHaveCount(0);
  expect(await countNavyElements(page, '.pce-roadmap, .pce-roadmap *')).toBe(0);

  // Zero horizontal overflow on desktop 1366x650 and mobile 390x844
  await expectZeroHorizontalOverflow(page);
  await captureViewportScreenshot(page, 'pce-v2-student-roadmap-1366x650.png');

  await page.setViewportSize({ width: 390, height: 844 });
  await expectZeroHorizontalOverflow(page);
  await captureViewportScreenshot(page, 'pce-v2-student-roadmap-mobile-390x844.png');
});

test('Flow C: teacher reviews pending Module 1 on /teacher/kiem-duyet-noi-dung with compact 4-pill strip, edits cleanly, approves, and stays overflow-free', async ({
  page,
}) => {
  let approved = false;
  let patchBody: Record<string, unknown> | null = null;
  let patchIdempotencyKey: string | undefined;

  const pendingQueueItem = {
    module: {
      id: module1Id,
      framework_id: frameworkId,
      module_index: 1,
      title: 'Module 1: Nghe hiểu cuộc họp công việc',
      target_cefr: 'B1',
      learning_objectives: ['Nghe hiểu ý chính cuộc họp ngắn', 'Phản hồi mốc thời gian rõ ràng'],
      topics: ['meetings', 'scheduling'],
      status: 'pending_review',
      synced_plan_id: null,
      approved_by: null,
      approved_at: null,
      version: 1,
      created_at: NOW,
      updated_at: NOW,
      lessons: [
        {
          id: lesson1Id,
          lesson_index: 1,
          booked_lesson_id: null,
          title: 'Khởi động cấu trúc họp nhóm',
          plan: { duration_minutes: 45 },
          status: 'pending_review',
          created_at: NOW,
          updated_at: NOW,
        },
      ],
    },
    enrollment_id: enrollmentId,
    student_id: studentId,
    student_name: 'Minh Học Viên',
    course_title: 'Tiếng Anh Công Việc 1-1',
    entry_cefr: 'A2',
    target_cefr: 'B1',
    assessment_mode: 'full',
    provenance: 'hybrid',
    validation_report: PASSING_VALIDATION,
    retrieved_citations: [
      {
        content_index_id: audioAssetId,
        source_kind: 'r2_asset',
        title: 'Hội thoại họp dự án B1 (R2)',
        cefr_level: 'B1',
        license: 'CC-BY-4.0',
        mime_type: 'audio/wav',
        r2_key: 'learning-content/b1-meetings.wav',
        stream_url: `/api/v1/pce/content-assets/${audioAssetId}/stream`,
      },
      {
        content_index_id: pdfAssetId,
        source_kind: 'r2_asset',
        title: 'Phiếu mẫu câu cập nhật dự án (PDF)',
        cefr_level: 'B1',
        license: 'FluentDuo-Internal',
        mime_type: 'application/pdf',
        r2_key: 'learning-content/b1-meeting-guide.pdf',
        stream_url: `/api/v1/pce/content-assets/${pdfAssetId}/stream`,
      },
    ],
    packages: [],
  };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacherUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/teacher/roster') {
      return route.fulfill({
        json: {
          items: [
            {
              enrollment_id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: courseId,
              course_title: 'Tiếng Anh Công Việc 1-1',
              package_units: 12,
              onboarding_policy: 'flexible',
              onboarding_status: 'ready',
              status: 'active',
              version: 1,
              created_at: NOW,
              student_name: 'Minh Học Viên',
            },
          ],
          summary: { active_students: 1, needing_attention: 0 },
        },
      });
    }
    if (path === '/api/v1/teacher/pce/review-queue' && req.method() === 'GET') {
      return route.fulfill({
        json: approved ? { items: [], total: 0 } : { items: [pendingQueueItem], total: 1 },
      });
    }
    if (path === `/api/v1/teacher/pce/modules/${module1Id}/review` && req.method() === 'PATCH') {
      patchBody = req.postDataJSON() as Record<string, unknown>;
      patchIdempotencyKey = req.headers()['idempotency-key'];
      approved = true;
      return route.fulfill({
        json: {
          module: {
            ...pendingQueueItem.module,
            title: String(patchBody.title ?? pendingQueueItem.module.title),
            learning_objectives:
              (patchBody.learning_objectives as string[] | undefined) ??
              pendingQueueItem.module.learning_objectives,
            topics: (patchBody.topics as string[] | undefined) ?? pendingQueueItem.module.topics,
            status: 'approved',
            synced_plan_id: syncedPlanId,
            approved_by: teacherId,
            approved_at: NOW,
            version: 2,
          },
          synced_plan_id: syncedPlanId,
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/teacher/kiem-duyet-noi-dung');

  const queue = page.getByTestId('pce-teacher-review-queue');
  await expect(queue).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Kiểm duyệt giáo trình' })).toBeVisible();
  await expect(queue.getByText('1 bản chờ duyệt')).toBeVisible();

  const card = page.getByTestId(`pce-review-card-${module1Id}`);
  await expect(card).toBeVisible();
  await expect(card.getByText('Minh Học Viên')).toBeVisible();
  await expect(card.getByText('M1', { exact: true })).toBeVisible();
  await expect(card.getByText('A2 → B1', { exact: true })).toBeVisible();
  await expect(card.getByText('Kho R2 + AI', { exact: true })).toBeVisible();
  await expect(card.getByText('Chờ duyệt', { exact: true })).toBeVisible();

  // Verify initial module title had leading "Module 1: " stripped cleanly
  await expect(card.getByLabel('Tên module')).toHaveValue('Nghe hiểu cuộc họp công việc');

  // Verify compact single-row 4-pill validation strip (.pce-axis-pill)
  const axisStrip = card.locator('.pce-axis-strip');
  await expect(axisStrip.locator('.pce-axis-pill')).toHaveCount(4);
  for (const axisLabel of ['Độ khó', 'Chính xác', 'Bản quyền', 'Rubric']) {
    const pill = axisStrip.locator('.pce-axis-pill', { hasText: axisLabel });
    await expect(pill).toHaveAttribute('data-passed', 'true');
    await expect(pill).toHaveAttribute('aria-label', `${axisLabel}: Đạt`);
  }
  await expect(card.locator('audio.pce-asset-audio')).toHaveAttribute(
    'src',
    `/api/v1/pce/content-assets/${audioAssetId}/stream`,
  );

  // Desktop 1366x650 and Mobile 390x844 responsive check
  await expectZeroHorizontalOverflow(page);
  await captureViewportScreenshot(page, 'pce-v2-teacher-review-1366x650.png');

  await page.setViewportSize({ width: 390, height: 844 });
  await expectZeroHorizontalOverflow(page);
  await captureViewportScreenshot(page, 'pce-v2-teacher-review-mobile-390x844.png');

  await page.setViewportSize({ width: 1366, height: 650 });

  // Edit crisp fields (Tên module, Mục tiêu, Ghi chú) and click Phê duyệt & phát hành
  await card.getByLabel('Tên module', { exact: true }).fill('Báo cáo & Phản hồi cuộc họp');
  await card
    .getByLabel('Mục tiêu', { exact: true })
    .fill('Nghe hiểu ý chính cuộc họp ngắn\nTrình bày cập nhật tiến độ trong 2 phút');
  await card
    .getByLabel('Ghi chú', { exact: true })
    .fill('Đã điều chỉnh mục tiêu bám sát buổi họp thực tế');

  await card.getByRole('button', { name: 'Phê duyệt & phát hành' }).click();

  await expect
    .poll(() => patchBody)
    .toMatchObject({
      action: 'approve',
      version: 1,
      title: 'Báo cáo & Phản hồi cuộc họp',
      learning_objectives: [
        'Nghe hiểu ý chính cuộc họp ngắn',
        'Trình bày cập nhật tiến độ trong 2 phút',
      ],
      topics: ['meetings', 'scheduling'],
      review_note: 'Đã điều chỉnh mục tiêu bám sát buổi họp thực tế',
    });
  expect(patchIdempotencyKey).toBeTruthy();

  await expect(queue.getByText('Đã phê duyệt và đồng bộ lộ trình.')).toBeVisible();
  await expect(queue.getByText('0 bản chờ duyệt')).toBeVisible();
});

test('Flow D: admin AI Settings displays split Text/OpenRouter controls (fallback_model, reasoning_effort, flint preset) and independent Audio/TTS channel card', async ({
  page,
}) => {
  const defaultSettings = {
    ai_enabled: true,
    execution_mode: 'live' as const,
    provider: 'gemini_rest' as const,
    api_url: null as string | null,
    model: 'gemini-2.5-flash',
    fallback_model: null as string | null,
    reasoning_effort: 'low' as const,
    daily_user_limit: 50,
    learner_daily_limit: 20,
    max_input_chars: 12000,
    max_audio_bytes: 5242880,
    audio_mode: 'browser_only' as const,
    audio_provider: 'disabled' as const,
    audio_api_url: null as string | null,
    audio_model: null as string | null,
    audio_tts_model: null as string | null,
    consent_default: 'allowed' as const,
    tts_model: null as string | null,
    tts_voice: null as string | null,
    tts_api_url: null as string | null,
    timeout_ms: 45000,
  };

  let currentSettings = {
    ...defaultSettings,
    has_overrides: false,
    api_key_configured: false,
    api_key_source: 'none' as 'database' | 'env' | 'none',
    api_key_hint: null as string | null,
    api_key_unreadable: false,
    audio_api_key_configured: false,
    audio_api_key_source: 'none' as 'database' | 'env' | 'none',
    audio_api_key_hint: null as string | null,
    audio_api_key_unreadable: false,
    version: 1,
    updated_at: NOW,
    updated_by_name: 'Quản trị FluentDuo',
    defaults: defaultSettings,
  };

  let savedBody: Record<string, unknown> | null = null;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: adminUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/admin/ai-settings' && req.method() === 'GET') {
      return route.fulfill({ json: currentSettings });
    }
    if (path === '/api/v1/admin/ai-settings' && req.method() === 'PUT') {
      savedBody = req.postDataJSON() as Record<string, unknown>;
      currentSettings = {
        ...currentSettings,
        provider: savedBody.provider as typeof currentSettings.provider,
        model: String(savedBody.model ?? currentSettings.model),
        fallback_model: (savedBody.fallback_model as string | null) ?? null,
        reasoning_effort: savedBody.reasoning_effort as typeof currentSettings.reasoning_effort,
        audio_provider: savedBody.audio_provider as typeof currentSettings.audio_provider,
        audio_api_url: (savedBody.audio_api_url as string | null) ?? null,
        audio_model: (savedBody.audio_model as string | null) ?? null,
        audio_tts_model: (savedBody.audio_tts_model as string | null) ?? null,
        has_overrides: true,
        api_key_configured: true,
        api_key_source: 'database',
        api_key_hint: '••••0001',
        audio_api_key_configured: true,
        audio_api_key_source: 'database',
        audio_api_key_hint: '••••0002',
        version: currentSettings.version + 1,
      };
      return route.fulfill({ json: currentSettings });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/admin/tac-vu-ai/cau-hinh');

  await expect(page.getByRole('heading', { name: 'Cấu hình AI' })).toBeVisible();

  await page.getByLabel('Nhà cung cấp', { exact: true }).selectOption('openai_compatible');
  await expect(page.getByLabel('Mô hình chính')).toHaveValue('gpt-4o-mini');

  const flintPresetBtn = page.getByRole('button', { name: 'recursive/flint-v1.1:free' });
  await expect(flintPresetBtn).toBeVisible();
  await flintPresetBtn.click();
  await expect(page.getByLabel('Mô hình chính')).toHaveValue('recursive/flint-v1.1:free');

  await page.getByLabel('Mô hình dự phòng').fill('google/gemma-3-27b-it:free');
  await page.getByLabel('Mức suy luận').selectOption('low');
  await page.getByLabel('Khóa API (API Key)').fill('test-openrouter-key-0001');

  await expect(page.getByText('Kênh âm thanh & TTS', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Dịch vụ âm thanh')).toHaveValue('disabled');
  await expect(page.getByText(/Kênh âm thanh đang tắt/)).toBeVisible();

  await page.getByLabel('Dịch vụ âm thanh').selectOption('openai_compatible');
  await page.getByLabel('Endpoint kênh âm thanh').fill('https://audio.example.com/v1');
  await page.getByLabel('Mô hình chấm Nói').fill('gpt-4o-mini-audio-preview');
  await page.getByLabel('Mô hình tạo giọng đọc').fill('gpt-4o-mini-tts');
  await page.getByLabel('Khóa API kênh âm thanh').fill('test-audio-channel-key-0002');

  await expectZeroHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Lưu cấu hình' }).click();

  await expect
    .poll(() => savedBody)
    .toMatchObject({
      provider: 'openai_compatible',
      model: 'recursive/flint-v1.1:free',
      fallback_model: 'google/gemma-3-27b-it:free',
      reasoning_effort: 'low',
      audio_provider: 'openai_compatible',
      audio_api_url: 'https://audio.example.com/v1',
      audio_model: 'gpt-4o-mini-audio-preview',
      audio_tts_model: 'gpt-4o-mini-tts',
    });

  await page.setViewportSize({ width: 390, height: 844 });
  await expectZeroHorizontalOverflow(page);
});
