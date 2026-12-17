import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const enrollmentId = '00000000-0000-4000-8000-000000000101';
const studentId = '00000000-0000-4000-8000-000000000102';
const teacherId = '00000000-0000-4000-8000-000000000103';
const adminId = '00000000-0000-4000-8000-000000000104';
const lessonId = '00000000-0000-4000-8000-000000000105';
const assignmentId = '00000000-0000-4000-8000-000000000106';

const users: Record<'student' | 'teacher' | 'admin', User> = {
  student: {
    id: studentId,
    display_name: 'Nguyễn Minh Anh',
    email: 'minhanh@example.invalid',
    roles: ['student'],
    permissions: [],
    admin_roles: [],
    status: 'active',
    version: 1,
    must_change_password: false,
    created_at: '2026-10-01T00:00:00Z',
  },
  teacher: {
    id: teacherId,
    display_name: 'Trần Thu Lan',
    email: 'thulan@example.invalid',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    status: 'active',
    version: 1,
    must_change_password: false,
    created_at: '2026-10-01T00:00:00Z',
  },
  admin: {
    id: adminId,
    display_name: 'Lê Hoàng Nam',
    email: 'admin@example.invalid',
    roles: ['admin'],
    permissions: [...ADMIN_PERMISSIONS],
    admin_roles: [],
    status: 'active',
    version: 1,
    must_change_password: false,
    created_at: '2026-10-01T00:00:00Z',
  },
};

const sampleEnrollment = {
  id: enrollmentId,
  student_id: studentId,
  student_display_name: 'Nguyễn Minh Anh',
  mentor_id: teacherId,
  course_id: '00000000-0000-4000-8000-000000000201',
  course_title_snapshot: 'IELTS Speaking & Writing 1–1',
  agreed_price_vnd: 9600000,
  status: 'active',
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'ready',
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

const sampleLesson = {
  id: lessonId,
  enrollment_id: enrollmentId,
  student_id: studentId,
  teacher_id: teacherId,
  starts_at: '2026-10-25T12:00:00Z',
  ends_at: '2026-10-25T13:00:00Z',
  status: 'scheduled',
  version: 1,
  meeting_url: 'https://meet.example.invalid/fluentduo-room',
  has_notes: false,
  has_feedback: false,
};

const sampleDashboard = {
  as_of: '2026-10-24T10:00:00Z',
  today: '2026-10-24',
  from: '2026-10-01',
  to: '2026-10-24',
  from_instant: '2026-09-30T17:00:00Z',
  to_exclusive: '2026-10-24T17:00:00Z',
  counts: { active_students: 128, active_teachers: 14, active_enrollments: 146, active_courses: 8 },
  receipts: { amount_vnd: 48600000, count: 16 },
  refunds: { amount_vnd: 1200000, count: 1 },
  bank_exceptions: 2,
  pending_refunds: {
    count: 1,
    items: [
      {
        id: lessonId,
        enrollment_id: enrollmentId,
        student_name: 'Nguyễn Minh Anh',
        amount_vnd: 600000,
        status: 'pending',
        created_at: '2026-10-24T09:00:00Z',
      },
    ],
  },
  lessons_today: {
    count: 1,
    items: [
      {
        id: lessonId,
        enrollment_id: enrollmentId,
        student_name: 'Nguyễn Minh Anh',
        teacher_name: 'Trần Thu Lan',
        starts_at: '2026-10-24T12:00:00Z',
        ends_at: '2026-10-24T13:00:00Z',
        status: 'scheduled',
      },
    ],
  },
  pending_payments: {
    count: 1,
    items: [
      {
        id: lessonId,
        enrollment_id: enrollmentId,
        student_name: 'Nguyễn Minh Anh',
        amount_vnd: 4800000,
        created_at: '2026-10-23T08:30:00Z',
      },
    ],
  },
  admissions: { pending: 3, needs_information: 1 },
  overdue_lessons: { count: 0, items: [] },
  low_credits: {
    count: 1,
    items: [
      {
        enrollment_id: enrollmentId,
        student_name: 'Nguyễn Minh Anh',
        course_title: 'IELTS Speaking & Writing 1–1',
        available: 1,
        reserved: 1,
      },
    ],
  },
};

async function contrastRatio(target: Locator, property: 'color' | 'borderTopColor' = 'color') {
  return target.evaluate((element, colorProperty) => {
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (color: number[]) =>
      color.slice(0, 3).reduce((sum, channel, index) => {
        const value = channel / 255;
        return (
          sum +
          (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) *
            ([0.2126, 0.7152, 0.0722][index] ?? 0)
        );
      }, 0);
    let ancestor: Element | null = element;
    let background = [255, 255, 255];
    while (ancestor) {
      const color = rgb(getComputedStyle(ancestor).backgroundColor);
      if (color.length === 3 || (color.length === 4 && (color[3] ?? 0) >= 0.9)) {
        background = color;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    const front = luminance(rgb(getComputedStyle(element)[colorProperty]));
    const back = luminance(background);
    return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
  }, property);
}

async function mockApi(page: Page, role: 'student' | 'teacher' | 'admin') {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users[role] });
    if (path === '/notifications')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000901',
              event_type: 'lesson_booked',
              title: 'Đã xác nhận buổi học tiếp theo',
              body: 'Buổi học 1–1 vào Chủ Nhật 25/10 lúc 19:00–20:00.',
              status: 'delivered',
              due_at: '2026-10-24T08:00:00Z',
              delivered_at: '2026-10-24T08:00:05Z',
              read_at: null,
              lesson_id: null,
              version: 1,
              category: 'lesson_reminder',
            },
          ],
          next_cursor: null,
          unread_count: 2,
        },
      });
    if (path === '/scheduling/limits')
      return route.fulfill({
        json: {
          max_range_ms: 30 * 86_400_000,
          min_availability_ms: 1_800_000,
        },
      });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/enrollments/' + enrollmentId + '/credit-ledger')
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 8, reserved: 2, consumed: 6 },
          detailed_totals: { available: 8, lesson_reserved: 2, refund_held: 0, consumed: 6 },
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/credit-lots')
      return route.fulfill({
        json: {
          balance: { available: 8, lesson_reserved: 2, refund_held: 0, consumed: 6, refunded: 0 },
          legacy_blocked: false,
          lots: [],
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/refund-quote')
      return route.fulfill({
        json: {
          max_refundable_units: 8,
          units: 1,
          amount_vnd: 600000,
          allocations: [],
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/payment-order-quote')
      return route.fulfill({
        json: {
          available: true,
          can_choose_credit_units: true,
          enrollment_id: enrollmentId,
          credit_units: 8,
          amount_vnd: 4800000,
          unit_price_vnd: 600000,
          min_credit_units: 1,
          max_credit_units: 40,
          default_credit_units: 8,
          blocked_code: null,
          reason: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/learning-plans')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000301',
              enrollment_id: enrollmentId,
              revision: 2,
              status: 'published',
              goal: 'Đạt IELTS Speaking 7.0 và viết mạch lạc Task 2',
              version: 2,
              items: [
                {
                  id: '00000000-0000-4000-8000-000000000302',
                  skill: 'speaking',
                  objective: 'Mở rộng ý Part 3 rõ ràng với ví dụ cụ thể',
                  target_score: 75,
                  target_date: '2026-11-30',
                  stage_status: 'in_progress',
                },
              ],
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/progress')
      return route.fulfill({
        json: {
          rubric_version: 'internal-v1',
          comparison_available: true,
          baseline: {
            id: '00000000-0000-4000-8000-000000000401',
            assessed_at: '2026-10-02T10:00:00Z',
            scores: [
              { skill: 'listening', score: 66, rationale: 'Hiểu ý chính.' },
              { skill: 'speaking', score: 62, rationale: 'Còn ngập ngừng.' },
              { skill: 'reading', score: 68, rationale: 'Đọc tốt.' },
              { skill: 'writing', score: 60, rationale: 'Cần củng cố bố cục.' },
            ],
          },
          latest: {
            id: '00000000-0000-4000-8000-000000000402',
            assessed_at: '2026-10-18T10:00:00Z',
            scores: [
              { skill: 'listening', score: 75, rationale: 'Nghe tốt.' },
              { skill: 'speaking', score: 72, rationale: 'Mở rộng ý Part 3.' },
              { skill: 'reading', score: 78, rationale: 'Đọc nhanh.' },
              { skill: 'writing', score: 71, rationale: 'Lập luận rõ.' },
            ],
          },
          skills: [
            { skill: 'listening', baseline: 66, latest: 75, delta: 9 },
            { skill: 'speaking', baseline: 62, latest: 72, delta: 10 },
            { skill: 'reading', baseline: 68, latest: 78, delta: 10 },
            { skill: 'writing', baseline: 60, latest: 71, delta: 11 },
          ],
          lessons: { completed: 6, no_show: 0, cancelled: 1, rescheduled: 1, scheduled: 2 },
          assignments: { assigned: 4, submitted: 3, reviewed: 2 },
        },
      });
    if (path === '/assignments')
      return route.fulfill({
        json: {
          items: [
            {
              id: assignmentId,
              enrollment_id: enrollmentId,
              title: 'IELTS Writing Task 2 — Remote Work',
              instructions: 'Viết bài luận 250 từ phân tích ưu nhược điểm làm việc từ xa.',
              due_at: '2026-10-27T11:00:00Z',
              action_due_at: '2026-10-27T11:00:00Z',
              submission_state: 'not_submitted',
              focus_skill: 'writing',
              created_at: '2026-10-22T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/lessons')
      return route.fulfill({ json: { items: [sampleLesson], next_cursor: null } });
    if (path === '/teachers')
      return route.fulfill({ json: { items: [users.teacher], next_cursor: null } });
    if (path === '/users') {
      const requestedRole = url.searchParams.get('role');
      const allUsers = [users.student, users.teacher, users.admin];
      return route.fulfill({
        json: {
          items: requestedRole
            ? allUsers.filter((candidate) =>
                candidate.roles.includes(requestedRole as User['roles'][number]),
              )
            : allUsers,
          next_cursor: null,
        },
      });
    }
    if (path === '/courses')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000201',
              code: 'IELTS-SW-16',
              title: 'IELTS Speaking & Writing 1–1',
              package_units: 16,
              price_vnd: 9600000,
              onboarding_policy: 'flexible',
              active: true,
              status: 'active',
              version: 1,
              created_at: '2026-09-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/audit-events')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000991',
              entity_type: 'payment',
              entity_id: '00000000-0000-4000-8000-000000000601',
              action: 'payment.confirmed',
              actor_id: adminId,
              trace_id: 'trc-20261024-001',
              safe_metadata: { reason: 'Đối chiếu giao dịch' },
              created_at: '2026-10-24T08:45:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/reports/teaching-quality')
      return route.fulfill({
        json: {
          teacher_id: teacherId,
          teacher_name: 'Trần Thu Lan',
          from: '2026-09-01T00:00:00Z',
          to: '2026-10-01T00:00:00Z',
          as_of: '2026-10-24T10:00:00Z',
          lessons: { completed: 24, no_show: 1, cancelled: 1, pending_overdue: 0 },
          completion_rate: 0.923,
          feedback_count: 18,
          feedback_rate: 0.75,
          minimum_feedback_count: 3,
          insufficient_data: false,
          average_satisfaction: 4.85,
          average_content_fit: 4.9,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/ai-consent')
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          allowed: true,
          can_update: true,
          ai_enabled: true,
          source: 'explicit',
          updated_at: '2026-10-05T09:00:00Z',
          version: 1,
        },
      });
    if (path === '/ai-practice/recommendations')
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          practice_access: 'full',
          ai_enabled: true,
          execution_mode: 'live',
          daily_used: 1,
          daily_limit: 10,
          audio_mode: 'browser_only',
          resolved_rubric: {
            version: 'internal-v1',
            title: 'Thang năng lực FluentDuo 100 điểm',
            scale_min: 0,
            scale_max: 100,
            scale_step: 1,
            unit_label: 'điểm',
            aggregation_rule: 'direct_skill',
            review_status: 'approved',
            active: true,
            criteria: [],
          },
          due_review_count: 0,
          mastered_review_count: 0,
          weakest_skills: [],
          active_goals: [],
          recent_errors: [],
          recent_takeaways: [],
          recommendations: [],
        },
      });
    if (path === '/ai-practice/study-summary')
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          as_of_date: '2026-10-24',
          timezone: 'Asia/Ho_Chi_Minh',
          streak: { current_streak_days: 3, longest_streak_days: 5, studied_today: true },
          weekly_goal: {
            target_days: 5,
            active_days: 3,
            goal_met: false,
            days: [
              {
                date: '2026-10-19',
                active: true,
                is_today: false,
                is_future: false,
                activity_count: 1,
              },
              {
                date: '2026-10-20',
                active: false,
                is_today: false,
                is_future: false,
                activity_count: 0,
              },
              {
                date: '2026-10-21',
                active: true,
                is_today: false,
                is_future: false,
                activity_count: 2,
              },
              {
                date: '2026-10-22',
                active: false,
                is_today: false,
                is_future: false,
                activity_count: 0,
              },
              {
                date: '2026-10-23',
                active: false,
                is_today: false,
                is_future: false,
                activity_count: 0,
              },
              {
                date: '2026-10-24',
                active: true,
                is_today: true,
                is_future: false,
                activity_count: 1,
              },
              {
                date: '2026-10-25',
                active: false,
                is_today: false,
                is_future: true,
                activity_count: 0,
              },
            ],
          },
          roadmap: {
            phase: 'active_plan',
            plan_id: '00000000-0000-4000-8000-000000000301',
            plan_revision: 2,
            plan_goal: 'Đạt IELTS Speaking 7.0 và viết mạch lạc Task 2',
            completion_percent: 50,
            completed_goals: 1,
            total_goals: 2,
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
            due_count: 3,
            active_count: 10,
            mastered_count: 4,
            learner_saved_count: 2,
            reviewed_today_count: 1,
          },
          skill_progress: [],
        },
      });
    if (path === '/ai-practice/coach-ask' && route.request().method() === 'POST') {
      const reqBody = route.request().postDataJSON() as {
        enrollment_id?: string;
        question?: string;
        route_context?: string;
      };
      const cleanQ = reqBody?.question ?? 'Câu hỏi';
      const enr = reqBody?.enrollment_id ?? enrollmentId;
      return route.fulfill({
        json: {
          id: 'coach-api-reply-1',
          question: cleanQ,
          thought_summary: 'Phản hồi trực tiếp từ máy chủ AI',
          answer: 'Dữ liệu máy chủ cho thấy bạn nên ôn các thẻ FSRS đến hạn trước.',
          provider_name: 'gemini_rest',
          model_name: 'gemini-2.5-flash',
          action_card: {
            title: 'Ôn thẻ FSRS đến hạn',
            badge: '3 thẻ',
            detail: 'Mở Sổ từ FSRS từ dữ liệu thật.',
            primary_label: 'Áp dụng',
            primary_to: `/student/on-tap?den-han=1&ho-so=${enr}`,
            secondary_label: null,
            secondary_to: null,
          },
        },
      });
    }
    if (path === '/ai-practice/review-cards')
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          summary: {
            due_count: 0,
            mastered_count: 0,
            box_counts: { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    if (path === '/students/' + studentId)
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: 'Nguyễn Minh Anh',
          email: 'minhanh@example.invalid',
          target_description: 'Đạt IELTS 7.0 trong 4 tháng',
          notes: '',
          version: 1,
        },
      });
    if (path === '/admin/dashboard') return route.fulfill({ json: sampleDashboard });
    if (path === '/reassessment-checkpoints')
      return route.fulfill({ json: { items: [], next_cursor: null } });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
}

test('landing and auth remain untouched without workspace shell override', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('[data-workspace-shell]')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: resolve(folder, 'landing-1440.png') });

  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } }),
  );
  await page.goto('/dang-nhap');
  await expect(page.locator('[data-workspace-shell]')).toHaveCount(0);
  const authHeading = page.getByRole('heading', { name: 'Đăng nhập', exact: true });
  await expect(authHeading).toBeVisible();
  const authStyles = await authHeading.evaluate((element) => {
    const computed = getComputedStyle(element);
    return { fontWeight: computed.fontWeight, color: computed.color };
  });
  expect(authStyles.fontWeight).toBe('700');
  expect(authStyles.color).toBe('rgb(13, 28, 77)');
});

async function waitForWorkspaceReady(
  page: Page,
  role: 'student' | 'teacher' | 'admin',
  heading: string,
) {
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  if (role === 'student') {
    await expect(page.getByRole('region', { name: 'Số buổi học', exact: true })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Hiệu suất học tập', exact: true }),
    ).toBeVisible();
    const viewportWidth = page.viewportSize()?.width ?? 1440;
    if (viewportWidth >= 768) {
      await expect(page.getByTestId('learner-ai-fab')).toBeVisible();
    } else {
      await expect(page.getByTestId('learner-ai-fab')).toHaveCount(0);
      await expect(page.getByTestId('learner-ai-toggle')).toBeVisible();
    }
    await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
  } else if (role === 'teacher') {
    await expect(page.getByRole('link', { name: 'Xem buổi học', exact: true })).toBeVisible();
  } else {
    await expect(page.getByRole('heading', { name: 'Tiền đã hoàn', exact: true })).toBeVisible();
  }
  await expect(page.locator('.load-state[role="status"]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

for (const [role, routePath, heading] of [
  ['student', '/student', 'Hôm nay'],
  ['teacher', '/teacher', 'Lịch dạy'],
  ['admin', '/admin', 'Tổng quan trung tâm'],
] as const) {
  test(`${role} workspace meets WCAG 2.0 AA contrast, touch targets, keyboard access and responsive layout`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page, role);

    const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
    await mkdir(folder, { recursive: true });

    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await page.goto(routePath);
      await waitForWorkspaceReady(page, role, heading);

      // Zero eyebrows inside authenticated workspaces ("nói ít hiểu nhiều" & Craft Floor)
      await expect(page.locator('[data-workspace-shell] .eyebrow')).toHaveCount(0);

      // Zero horizontal overflow
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        `${role} overflow at ${width}px`,
      ).toBe(true);

      // WCAG 2.0 AA heading contrast >= 4.5:1
      expect(await contrastRatio(page.getByRole('heading', { level: 1 }))).toBeGreaterThanOrEqual(
        4.5,
      );

      // Role-specific navigation & 44px touch targets
      if (role === 'student') {
        const links = page.locator('nav.nav-dock a');
        await expect(links).toHaveCount(width >= 768 ? 7 : 5);
        for (const link of await links.all()) {
          const box = await link.boundingBox();
          expect(box && box.width >= 44 && box.height >= 44).toBe(true);
          expect(await contrastRatio(link)).toBeGreaterThanOrEqual(4.5);
        }
        const tabs = page.locator('[role="tab"]:visible');
        expect(await tabs.count()).toBeGreaterThanOrEqual(7);
        for (const tab of await tabs.all()) {
          const tabBox = await tab.boundingBox();
          expect(tabBox && tabBox.height >= 44).toBe(true);
          expect(await contrastRatio(tab)).toBeGreaterThanOrEqual(4.5);
        }
        if (width >= 768) {
          const aiFab = page.getByTestId('learner-ai-fab');
          const aiFabBox = await aiFab.boundingBox();
          expect(aiFabBox && aiFabBox.width >= 44 && aiFabBox.height >= 44).toBe(true);
          expect(await contrastRatio(aiFab)).toBeGreaterThanOrEqual(4.5);
        } else {
          await expect(page.getByTestId('learner-ai-fab')).toHaveCount(0);
          const aiToggle = page.getByTestId('learner-ai-toggle');
          const aiToggleBox = await aiToggle.boundingBox();
          expect(aiToggleBox && aiToggleBox.width >= 44 && aiToggleBox.height >= 44).toBe(true);
          expect(await contrastRatio(aiToggle)).toBeGreaterThanOrEqual(4.5);
        }
      } else if (role === 'teacher') {
        if (width >= 801) {
          const links = page.locator('aside nav[aria-label="Điều hướng chính"] a');
          expect(await links.count()).toBeGreaterThanOrEqual(5);
          for (const link of await links.all()) {
            const box = await link.boundingBox();
            expect(box && box.width >= 44 && box.height >= 44).toBe(true);
            expect(await contrastRatio(link)).toBeGreaterThanOrEqual(4.5);
          }
        } else {
          const trigger = page.locator('button.teacher-sidebar-toggle');
          const box = await trigger.boundingBox();
          expect(box && box.width >= 44 && box.height >= 44).toBe(true);
        }
      } else if (width >= 768) {
        const links = page.locator(
          'aside[data-slot="sidebar"] nav[aria-label="Điều hướng chính"] a',
        );
        expect(await links.count()).toBeGreaterThanOrEqual(6);
        for (const link of await links.all()) {
          const box = await link.boundingBox();
          expect(box && box.width >= 44 && box.height >= 44).toBe(true);
          expect(await contrastRatio(link)).toBeGreaterThanOrEqual(4.5);
        }
      } else {
        const trigger = page.getByRole('button', { name: 'Mở menu quản trị', exact: true });
        const box = await trigger.boundingBox();
        expect(box && box.width >= 44 && box.height >= 44).toBe(true);

        if (width === 390) {
          await trigger.click();
          const sheet = page.locator('[data-slot="sheet-content"]');
          await expect(sheet).toBeVisible();
          const sheetLinks = sheet.locator('nav[aria-label="Điều hướng di động"] a');
          expect(await sheetLinks.count()).toBeGreaterThanOrEqual(6);
          for (const link of await sheetLinks.all()) {
            const linkBox = await link.boundingBox();
            expect(linkBox && linkBox.width >= 44 && linkBox.height >= 44).toBe(true);
            expect(await contrastRatio(link)).toBeGreaterThanOrEqual(4.5);
          }
          await page.keyboard.press('Escape');
          await expect(sheet).toHaveCount(0);

          await trigger.click();
          await expect(sheet).toBeVisible();
          const nextLink = sheet.getByRole('link', {
            name: 'Khóa học & Giáo trình',
            exact: true,
          });
          await nextLink.click();
          await expect(page).toHaveURL(/\/admin\/khoa-hoc$/);
          await expect(sheet).toHaveCount(0);
          await page.goto(routePath);
          await waitForWorkspaceReady(page, role, heading);
        }
      }

      if (width === 1440 || width === 390) {
        await page.screenshot({
          path: resolve(folder, `${role}-${width}.png`),
          fullPage: true,
        });
      }
    }

    // Keyboard check: skip link, InfoTip (admin), sidebar toggle (staff), and account dropdown
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(routePath);
    await waitForWorkspaceReady(page, role, heading);

    if (role === 'teacher' || role === 'admin') {
      const accountSummary = page.locator('details.account > summary');
      await accountSummary.focus();
      await page.keyboard.press('Enter');
      const logoutBtn = page.getByRole('button', { name: 'Đăng xuất', exact: true });
      await expect(logoutBtn).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(logoutBtn).not.toBeVisible();
    } else {
      const accountBtn = page.locator('.account-trigger');
      await accountBtn.focus();
      await page.keyboard.press('Enter');
      const logoutBtn = page.getByRole('button', { name: 'Đăng xuất', exact: true });
      await expect(logoutBtn).toBeVisible();
      // WCAG 2.0 AA keyboard reachability inside AccountDropdown popover
      let reachedLogout = false;
      for (let step = 0; step < 10; step++) {
        if (await logoutBtn.evaluate((el) => document.activeElement === el)) {
          reachedLogout = true;
          break;
        }
        await page.keyboard.press('Tab');
      }
      expect(reachedLogout, `${role} AccountDropdown Tab navigation must reach Đăng xuất`).toBe(
        true,
      );
      await page.keyboard.press('Escape');
      await expect(logoutBtn).toHaveCount(0);
      await expect(accountBtn).toBeFocused();
    }

    if (role === 'admin') {
      const collapseBtn = page.locator('button[data-slot="sidebar-trigger"]');
      await collapseBtn.click();
      await expect(page.locator('aside[data-slot="sidebar"]')).toHaveAttribute(
        'data-state',
        'collapsed',
      );
      await collapseBtn.click();
      await expect(page.locator('aside[data-slot="sidebar"]')).toHaveAttribute(
        'data-state',
        'expanded',
      );

      await page.keyboard.press('Control+b');
      await expect(page.locator('aside[data-slot="sidebar"]')).toHaveAttribute(
        'data-state',
        'collapsed',
      );
      await page.keyboard.press('Control+b');
      await expect(page.locator('aside[data-slot="sidebar"]')).toHaveAttribute(
        'data-state',
        'expanded',
      );
    }

    if (role === 'admin') {
      const fromInput = page.getByLabel('Từ ngày', { exact: true });
      await fromInput.focus();
      await page.keyboard.press('Control+b');
      await expect(page.locator('aside[data-slot="sidebar"]')).toHaveAttribute(
        'data-state',
        'expanded',
      );
      // Verify form input border contrast >= 3.0:1
      expect(await contrastRatio(fromInput, 'borderTopColor')).toBeGreaterThanOrEqual(3);
    }
  });
}

test('secondary workspace routes satisfy WCAG 2.0 AA touch targets, valid markup and overflow checks', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const cases: ReadonlyArray<{
    role: 'student' | 'teacher' | 'admin';
    path: string;
    heading: string;
    ready: (page: Page) => Promise<void>;
  }> = [
    {
      role: 'student',
      path: '/student/hoc-phi',
      heading: 'Học phí & hoàn buổi',
      ready: async (p) => {
        await expect(
          p.getByRole('heading', { name: 'Học phí & VietQR', exact: true }),
        ).toBeVisible();
        await expect(
          p.getByRole('heading', { name: 'Giao dịch ghi nhận', exact: true }),
        ).toBeVisible();
      },
    },
    {
      role: 'student',
      path: '/student/thong-bao',
      heading: 'Thông báo',
      ready: async (p) => {
        await expect(p.getByText('Đã xác nhận buổi học tiếp theo', { exact: true })).toBeVisible();
      },
    },
    {
      role: 'student',
      path: '/student/tu-luyen',
      heading: 'Chọn ôn tập',
      ready: async (p) => {
        await expect(p.getByTestId('ai-practice-settings-btn')).toBeVisible();
        await expect(p.getByTestId('study-hub-skills-grid')).toBeVisible();
        await expect(p.getByTestId('practice-review-deck')).toHaveCount(0);
      },
    },
    {
      role: 'student',
      path: '/student/tu-luyen/nghe',
      heading: 'Luyện Nghe',
      ready: async (p) => {
        await expect(p.locator('[data-learner-surface="focus"]')).toBeVisible();
        await expect(p.getByTestId('learner-focus-return')).toBeVisible();
        await expect(p.locator('.learner-fleet-rail')).toHaveCount(0);
      },
    },
    {
      role: 'student',
      path: '/student/on-tap',
      heading: 'Ôn tập & Sổ tay',
      ready: async (p) => {
        await expect(p.getByRole('heading', { name: 'Sổ tay học tập', exact: true })).toBeVisible();
      },
    },
    {
      role: 'teacher',
      path: '/teacher/chat-luong',
      heading: 'Chất lượng giảng dạy',
      ready: async (p) => {
        await expect(
          p.getByRole('heading', { name: 'Kết quả báo cáo', exact: true }),
        ).toBeVisible();
      },
    },
    {
      role: 'admin',
      path: '/admin/kiem-toan',
      heading: 'Nhật ký kiểm toán',
      ready: async (p) => {
        await expect(
          p.getByRole('heading', { name: 'Sự kiện kiểm toán', exact: true }),
        ).toBeVisible();
      },
    },
    {
      role: 'admin',
      path: '/admin/ho-so-moi',
      heading: 'Tạo hồ sơ học',
      ready: async (p) => {
        await expect(p.getByRole('button', { name: 'Tạo hồ sơ học', exact: true })).toBeVisible();
      },
    },
    {
      role: 'admin',
      path: '/admin/thanh-toan',
      heading: 'Thanh toán',
      ready: async (p) => {
        await expect(p.getByRole('tab', { name: 'Giao dịch', exact: true })).toBeVisible();
        await expect(
          p.getByRole('heading', { name: 'Lệnh thanh toán VietQR', exact: true }),
        ).toBeVisible();
      },
    },
  ];

  for (const item of cases) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await mockApi(page, item.role);

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await page.goto(item.path);
      await expect(page.getByRole('heading', { name: item.heading, exact: true })).toBeVisible();
      await item.ready(page);
      await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
      await expect(page.locator('.load-state[role="status"]')).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);

      await expect(page.locator('[data-workspace-shell] .eyebrow')).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        `${item.path} overflow at ${width}px`,
      ).toBe(true);
      expect(
        await page.evaluate(() => document.querySelectorAll('dl div > svg').length),
        `${item.path} invalid <dl> div > svg`,
      ).toBe(0);

      for (const summary of await page.locator('summary:visible').all()) {
        const box = await summary.boundingBox();
        expect(Boolean(box && box.height >= 44), `${item.path} summary < 44px at ${width}px`).toBe(
          true,
        );
      }

      for (const navLink of await page.locator('[data-workspace-shell] nav a:visible').all()) {
        const box = await navLink.boundingBox();
        expect(Boolean(box && box.height >= 44), `${item.path} nav link < 44px at ${width}px`).toBe(
          true,
        );
      }
    }

    if (item.path === '/admin/ho-so-moi') {
      const backLink = page.getByRole('link', { name: 'Về hồ sơ học', exact: true });
      await expect(backLink).toBeVisible();
      const firstChildIsSvg = await backLink.evaluate(
        (el) => el.firstElementChild?.tagName.toLowerCase() === 'svg',
      );
      expect(firstChildIsSvg).toBe(true);
    }
  }
});

test('LearnerDashboard interactive tabs, Dot-Matrix, keyboard nav, skip-link, contrast, and student password link', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 'student');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');

  // Desktop left-rail must stack above <main> and .learner-tabs-row so rail tooltips are never clipped
  const railStacking = await page.evaluate(() => {
    const parseZ = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return NaN;
      const raw = getComputedStyle(el).zIndex;
      return raw === 'auto' ? 0 : Number.parseInt(raw, 10);
    };
    return {
      rail: parseZ('aside.learner-fleet-rail'),
      main: parseZ('main#main'),
      tabs: parseZ('.learner-tabs-row'),
    };
  });
  expect(railStacking.rail).toBeGreaterThan(railStacking.main);
  expect(railStacking.rail).toBeGreaterThan(railStacking.tabs);
  expect(railStacking.rail).toBeLessThan(50);

  // Skip-link moves focus to #main
  const skipLink = page.getByRole('link', { name: 'Đến nội dung chính', exact: true });
  await skipLink.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();

  // Student AccountDropdown preserves exact label "Tài khoản <name>" (SC 2.5.3 + notifications.spec.ts) and exposes Đổi mật khẩu link
  const accountTrigger = page.getByLabel('Tài khoản ' + users.student.display_name, {
    exact: true,
  });
  await expect(accountTrigger).toBeVisible();
  await accountTrigger.click();
  const accountMenu = page.locator('.account-menu');
  await expect(accountMenu).toHaveAttribute('data-workspace-shell', 'learner');
  await expect(accountMenu.locator('.account-title')).toHaveCSS('color', 'rgb(28, 25, 23)');
  await expect(page.getByRole('link', { name: 'Đổi mật khẩu', exact: true })).toHaveAttribute(
    'href',
    '/doi-mat-khau',
  );
  await page.keyboard.press('Escape');

  // KPI 1 preserves .balance-main dd and .balance-pair dd selectors required by journey.spec.ts
  const creditsRegion = page.getByRole('region', { name: 'Số buổi học', exact: true });
  await expect(creditsRegion.locator('.balance-main dd')).toHaveText('8');
  await expect(creditsRegion.locator('.balance-pair dd').last()).toHaveText('6');

  // Activity Heatmap cell click updates aria-selected and aria-live readout, and toggles back to skill priority
  const perfRegion = page.getByRole('region', { name: 'Hiệu suất học tập', exact: true });
  const heatmap = perfRegion.getByTestId('learner-activity-heatmap');
  await expect(heatmap).toBeVisible();
  await expect(heatmap.locator('button')).toHaveCount(0);
  const todayCell = heatmap.locator('[role="gridcell"][data-heatmap-date="2026-10-24"]');
  await expect(todayCell).toHaveAttribute('aria-selected', 'false');
  await todayCell.click();
  await expect(todayCell).toHaveAttribute('aria-selected', 'true');
  await expect(perfRegion.locator('[aria-live="polite"]')).toContainText('Thứ 7, 24/10/2026');
  await expect(perfRegion.locator('[aria-live="polite"]')).toContainText('1 hoạt động');
  await todayCell.click();
  await expect(todayCell).toHaveAttribute('aria-selected', 'false');
  await expect(perfRegion.locator('[aria-live="polite"]')).toContainText('Viết: 71/100');

  // Heatmap uses WAI-ARIA grid + roving tabIndex (single Tab stop) + Enter/Space + arrow-key navigation
  await expect(heatmap.locator('[role="gridcell"][data-heatmap-date][tabindex="0"]')).toHaveCount(
    1,
  );
  await todayCell.focus();
  await page.keyboard.press('Enter');
  await expect(todayCell).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Space');
  await expect(todayCell).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('ArrowLeft');
  await expect(heatmap.locator('[role="gridcell"][data-heatmap-date="2026-10-17"]')).toBeFocused();
  await expect(heatmap.locator('[role="gridcell"][data-heatmap-date][tabindex="0"]')).toHaveCount(
    1,
  );

  // At 1024x768 (both default overlay scrollbar and +15px classic Windows scrollbar reservation),
  // all 36 weeks, 12 date ticks, square cells, T2..CN labels, and focus-ring edges fit without clipping
  const heatmapScroller = heatmap.getByTestId('learner-activity-heatmap-scroller');
  await page.setViewportSize({ width: 1024, height: 768 });
  for (const extraScrollbarPx of [0, 15]) {
    await page.evaluate((px) => {
      const main = document.querySelector<HTMLElement>('main#main');
      if (main) main.style.paddingRight = px > 0 ? `calc(1.5rem + ${px}px)` : '';
    }, extraScrollbarPx);
    const fit = await heatmap.evaluate((hm) => {
      const scroller = hm.querySelector<HTMLElement>(
        '[data-testid="learner-activity-heatmap-scroller"]',
      );
      if (!scroller) throw new Error('Missing heatmap scroller');
      const scrollerRect = scroller.getBoundingClientRect();
      const ticks = Array.from(scroller.querySelectorAll<HTMLElement>('[data-heatmap-tick]'));
      const clippedTicks = ticks
        .map((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const textRect = range.getBoundingClientRect();
          return {
            text: el.textContent?.trim() ?? '',
            leftDelta: textRect.left - scrollerRect.left,
            rightDelta: scrollerRect.right - textRect.right,
          };
        })
        .filter((t) => t.leftDelta < -0.5 || t.rightDelta < -0.5);
      const weekdayLabels = Array.from(hm.querySelectorAll<HTMLElement>('span')).filter((s) =>
        /^(T[2-7]|CN)$/.test(s.textContent?.trim() ?? ''),
      );
      const firstColCells = Array.from(
        scroller.querySelectorAll<HTMLElement>(
          '[role="grid"] > [role="row"]:first-child [role="gridcell"]',
        ),
      );
      const maxAlignDeltaY = Math.max(
        ...weekdayLabels.map((label, idx) => {
          const lr = label.getBoundingClientRect();
          const cr = firstColCells[idx]?.getBoundingClientRect();
          return cr ? Math.abs((lr.top + lr.bottom) / 2 - (cr.top + cr.bottom) / 2) : 99;
        }),
      );
      const firstCellRect = firstColCells[0]?.getBoundingClientRect();
      const lastCellRect = firstColCells[6]?.getBoundingClientRect();
      return {
        scrollWidth: scroller.scrollWidth,
        clientWidth: scroller.clientWidth,
        tickCount: ticks.length,
        clippedTicks,
        maxAlignDeltaY,
        cellWidth: firstCellRect?.width ?? 0,
        cellHeight: firstCellRect?.height ?? 0,
        leftRingClearance: firstCellRect ? firstCellRect.left - scrollerRect.left : 0,
        bottomRingClearance: lastCellRect ? scrollerRect.bottom - lastCellRect.bottom : 0,
      };
    });
    expect(fit.tickCount).toBe(12);
    expect(fit.scrollWidth).toBeLessThanOrEqual(fit.clientWidth + 1);
    expect(fit.clippedTicks).toEqual([]);
    expect(fit.maxAlignDeltaY).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.cellWidth - fit.cellHeight)).toBeLessThanOrEqual(0.5);
    expect(fit.leftRingClearance).toBeGreaterThanOrEqual(3);
    expect(fit.bottomRingClearance).toBeGreaterThanOrEqual(3);
    const readoutWidth = await perfRegion
      .locator('[aria-live="polite"]')
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(readoutWidth).toBeGreaterThanOrEqual(180);
  }
  await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('main#main');
    if (main) main.style.paddingRight = '';
  });

  // On mobile (390px -> 320px), initial right-pinned view follows shrink; once scrolled left, resize preserves scroll
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      heatmapScroller.evaluate((el) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 4),
    )
    .toBe(true);
  await page.setViewportSize({ width: 320, height: 844 });
  await expect
    .poll(() =>
      heatmapScroller.evaluate((el) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 4),
    )
    .toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      heatmapScroller.evaluate((el) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 4),
    )
    .toBe(true);
  await heatmapScroller.evaluate((el) => {
    el.scrollLeft = 0;
  });
  await page.setViewportSize({ width: 386, height: 780 });
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
  const mobileScrollAfterResize = await heatmapScroller.evaluate((el) => el.scrollLeft);
  expect(mobileScrollAfterResize).toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 1440, height: 900 });

  // Tabs group 1 (perfTab) with ArrowRight / ArrowLeft keyboard navigation
  const skillsTab = perfRegion.getByRole('tab', { name: 'Kỹ năng', exact: true });
  const scheduleTab = perfRegion.getByRole('tab', { name: 'Lịch 1–1', exact: true });
  await skillsTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(scheduleTab).toBeFocused();
  await expect(scheduleTab).toHaveAttribute('aria-selected', 'true');
  await expect(perfRegion.getByText('Buổi học tiếp theo', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(skillsTab).toHaveAttribute('aria-selected', 'true');

  // Tabs group 2 (trackerTab) switches across all 5 tabs via click + keyboard
  const trackerRegion = page.getByRole('region', { name: 'Theo dõi học tập', exact: true });
  const allTab = trackerRegion.getByRole('tab', { name: 'Tất cả', exact: true });
  await allTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(trackerRegion.getByRole('tab', { name: 'Cần làm', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await trackerRegion.getByRole('tab', { name: 'Lịch học', exact: true }).click();
  await expect(trackerRegion.locator('.lesson-tracker-link')).toHaveCount(1);
  await trackerRegion.getByRole('tab', { name: 'Chờ chấm', exact: true }).click();
  await expect(trackerRegion.getByText('Không có bài tập đang chờ chấm.')).toBeVisible();
  await trackerRegion.getByRole('tab', { name: 'Đã chấm', exact: true }).click();
  await expect(trackerRegion.getByText('Chưa có bài tập nào được chấm.')).toBeVisible();

  // Agenda mode keeps aria-controls valid and exits back to list view when clicking a filter tab
  await trackerRegion.getByTestId('tracker-mode-agenda').click();
  await expect(trackerRegion.getByTestId('tracker-agenda-view')).toBeVisible();
  const agendaAriaValid = await trackerRegion.evaluate((el) => {
    const activeTab = el.querySelector('[role="tab"][aria-selected="true"]');
    const controls = activeTab?.getAttribute('aria-controls');
    return Boolean(controls && document.getElementById(controls));
  });
  expect(agendaAriaValid).toBe(true);
  await trackerRegion.getByRole('tab', { name: 'Lịch học', exact: true }).click();
  await expect(trackerRegion.getByTestId('tracker-agenda-view')).toHaveCount(0);
  await expect(trackerRegion.locator('.lesson-tracker-link')).toHaveCount(1);

  // Tabs group 3 (coachTab) switches between Gợi ý & Mục tiêu inside floating Gia sư AI popup
  await page.getByTestId('learner-ai-fab').click();
  const coachRegion = page.getByRole('region', { name: 'Tự luyện AI giữa buổi học', exact: true });
  await expect(coachRegion).toBeVisible();
  await coachRegion.getByRole('tab', { name: 'Mục tiêu', exact: true }).click();
  await expect(
    coachRegion.getByText('Mở rộng ý Part 3 rõ ràng với ví dụ cụ thể', { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(coachRegion).toHaveCount(0);

  // Animated Aurora backdrop pauses when reduced motion is active and starts running when user turns motion on;
  // when in fallback (software WebGL / context loss), canvas is hidden and stays fallback across re-renders
  const auroraContainer = page.locator('.learner-aurora-backdrop .aurora-container');
  const auroraCanvas = page.locator('.learner-aurora-backdrop canvas.aurora-canvas');
  await expect(auroraContainer).toBeVisible();
  await expect(auroraContainer).toHaveAttribute('data-aurora-state', /^(paused|fallback)$/);
  const initialAuroraState = await auroraContainer.getAttribute('data-aurora-state');
  if (initialAuroraState === 'fallback') {
    await expect(auroraCanvas).toHaveCSS('display', 'none');
  }
  await accountTrigger.click();
  await page.getByLabel('Chuyển động giao diện').selectOption('on');
  await page.keyboard.press('Escape');
  if (initialAuroraState === 'fallback') {
    await expect(auroraContainer).toHaveAttribute('data-aurora-state', 'fallback');
    await expect(auroraCanvas).toHaveCSS('display', 'none');
  } else {
    await expect(auroraContainer).toHaveAttribute('data-aurora-state', 'running');
    await auroraCanvas.evaluate((el) =>
      el.dispatchEvent(new Event('webglcontextlost', { cancelable: true })),
    );
    await expect(auroraContainer).toHaveAttribute('data-aurora-state', 'fallback');
    await expect(auroraCanvas).toHaveCSS('display', 'none');
  }
  await accountTrigger.click();
  await page.getByLabel('Chuyển động giao diện').selectOption('system');
  await page.keyboard.press('Escape');
  await expect(auroraContainer).toHaveAttribute('data-aurora-state', 'fallback');
  await expect(auroraCanvas).toHaveCSS('display', 'none');

  // prefers-contrast: more disables Aurora backdrop & radial background image on learner shell and increases border contrast
  await page.emulateMedia({ contrast: 'more' });
  const contrastStyles = await page.locator('[data-workspace-shell="learner"]').evaluate((el) => ({
    backgroundImage: getComputedStyle(el).backgroundImage,
    border: getComputedStyle(el).getPropertyValue('--border').trim(),
    auroraDisplay: getComputedStyle(el.querySelector('.learner-aurora-backdrop') as HTMLElement)
      .display,
  }));
  expect(contrastStyles.backgroundImage).toBe('none');
  expect(contrastStyles.border).toBe('#78716c');
  expect(contrastStyles.auroraDisplay).toBe('none');

  // forced-colors: active preserves visible focus outline on keyboard-focused controls
  await page.emulateMedia({ contrast: 'no-preference', forcedColors: 'active' });
  await skillsTab.focus();
  const forcedOutline = await skillsTab.evaluate((el) => ({
    outlineStyle: getComputedStyle(el).outlineStyle,
    outlineWidth: parseFloat(getComputedStyle(el).outlineWidth),
  }));
  expect(forcedOutline.outlineStyle).not.toBe('none');
  expect(forcedOutline.outlineWidth).toBeGreaterThanOrEqual(2);
});

test('LearnerDashboard handles IELTS 0-9 scaling, >3 pending tasks, 0 credits, onboarding gate uniqueness, and error recovery', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));

  let failProgress = false;
  let failRecs = false;
  let failUpcoming = false;
  let baselineOnlyProgress = false;
  let onboardingStatus: 'ready' | 'awaiting_diagnostic' = 'ready';
  let creditAvailable = 0;
  const progressUrls: string[] = [];

  const ieltsRubric = {
    version: 'ielts-academic-v1',
    program: 'ielts_academic',
    title: 'IELTS Academic v1',
    scale_min: 0,
    scale_max: 9,
    step: 0.5,
    unit_label: 'band',
    aggregation_rule: 'mean_half_band',
    review_status: 'pending_specialist_review',
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/reassessment-checkpoints')
      return route.fulfill({ json: { items: [], next_cursor: null } });
    if (path === '/enrollments')
      return route.fulfill({
        json: {
          items: [
            {
              ...sampleEnrollment,
              onboarding_policy_snapshot:
                onboardingStatus === 'awaiting_diagnostic' ? 'diagnostic_required' : 'flexible',
              onboarding_status: onboardingStatus,
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/credit-ledger')
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: creditAvailable, reserved: 0, consumed: 0 },
          detailed_totals: {
            available: creditAvailable,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 0,
          },
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/learning-plans')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000301',
              enrollment_id: enrollmentId,
              revision: 1,
              status: 'published',
              goal: 'Đạt IELTS 7.0',
              version: 1,
              items: [
                {
                  id: '00000000-0000-4000-8000-000000000302',
                  skill: 'speaking',
                  objective: 'Nói mạch lạc Part 3',
                  target_score: 7,
                  target_date: '2026-11-30',
                },
              ],
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/assignments')
      return route.fulfill({
        json: {
          items: Array.from({ length: 5 }, (_, idx) => ({
            id: `00000000-0000-4000-8000-00000000070${idx}`,
            enrollment_id: enrollmentId,
            title: `Bài tập IELTS ${idx + 1}`,
            instructions: 'Hoàn thành bài tập.',
            due_at: `2026-10-2${5 + idx}T11:00:00Z`,
            action_due_at: `2026-10-2${5 + idx}T11:00:00Z`,
            submission_state: 'not_submitted',
            focus_skill: 'writing',
            created_at: '2026-10-22T00:00:00Z',
          })),
          next_cursor: null,
        },
      });
    if (path === '/assessments')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000402',
              enrollment_id: enrollmentId,
              status: 'published',
              rubric_version: 'ielts-academic-v1',
              rubric: ieltsRubric,
              assessed_at: '2026-10-18T10:00:00Z',
              scores: [
                { skill: 'listening', score: 6.5, rationale: '' },
                { skill: 'speaking', score: 6.5, rationale: '' },
                { skill: 'reading', score: 7.0, rationale: '' },
                { skill: 'writing', score: 6.5, rationale: '' },
              ],
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/progress') {
      progressUrls.push(url.search);
      if (failProgress)
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      return route.fulfill({
        json: {
          rubric_version: 'ielts-academic-v1',
          rubric: ieltsRubric,
          comparison_available: true,
          baseline: {
            id: '00000000-0000-4000-8000-000000000401',
            assessed_at: '2026-10-02T10:00:00Z',
            scores: [
              { skill: 'listening', score: 6.0, rationale: '' },
              { skill: 'speaking', score: 5.5, rationale: '' },
              { skill: 'reading', score: 6.5, rationale: '' },
              { skill: 'writing', score: 6.0, rationale: '' },
            ],
          },
          latest: baselineOnlyProgress
            ? null
            : {
                id: '00000000-0000-4000-8000-000000000402',
                assessed_at: '2026-10-18T10:00:00Z',
                scores: [
                  { skill: 'listening', score: 6.5, rationale: '' },
                  { skill: 'speaking', score: 6.5, rationale: '' },
                  { skill: 'reading', score: 7.0, rationale: '' },
                  { skill: 'writing', score: 6.5, rationale: '' },
                ],
              },
          skills: baselineOnlyProgress
            ? [
                { skill: 'listening', baseline: 6.0, latest: 6.0, delta: null },
                { skill: 'speaking', baseline: 5.5, latest: 5.5, delta: null },
                { skill: 'reading', baseline: 6.5, latest: 6.5, delta: null },
                { skill: 'writing', baseline: 6.0, latest: 6.0, delta: null },
              ]
            : [
                { skill: 'listening', baseline: 6.0, latest: 6.5, delta: 0.5 },
                { skill: 'speaking', baseline: 5.5, latest: 6.5, delta: 1.0 },
                { skill: 'reading', baseline: 6.5, latest: 7.0, delta: 0.5 },
                { skill: 'writing', baseline: 6.0, latest: 6.5, delta: 0.5 },
              ],
          lessons: { completed: 0, no_show: 0, cancelled: 0, rescheduled: 0, scheduled: 0 },
          assignments: { assigned: 5, submitted: 0, reviewed: 0 },
        },
      });
    }
    if (path === '/ai-practice/recommendations') {
      if (failRecs) return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          practice_access: 'full',
          ai_enabled: true,
          execution_mode: 'live',
          daily_used: 0,
          daily_limit: 10,
          audio_mode: 'browser_only',
          resolved_rubric: ieltsRubric,
          due_review_count: 0,
          mastered_review_count: 0,
          weakest_skills: [],
          active_goals: [],
          recent_errors: [],
          recent_takeaways: [],
          recommendations: [],
        },
      });
    }
    if (path === '/scheduling/limits') {
      if (failUpcoming)
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      return route.fulfill({
        json: { max_range_ms: 30 * 86_400_000, min_availability_ms: 1_800_000 },
      });
    }
    if (path === '/lessons' || path === '/teachers')
      return route.fulfill({ json: { items: [], next_cursor: null } });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');

  // Active rubric_version passed to /progress
  await expect
    .poll(() => progressUrls.some((q) => q.includes('rubric_version=ielts-academic-v1')))
    .toBe(true);

  // IELTS Band formatting (mean of 6.5, 6.5, 7.0, 6.5 = 6.625 -> Band 6,5/9, never 6.6 or /100)
  await page.getByTestId('learner-ai-fab').click();
  const coachRegion = page.getByRole('region', { name: 'Tự luyện AI giữa buổi học', exact: true });
  await expect(coachRegion).toBeVisible();
  await expect(coachRegion.getByTestId('learner-coach-context-strip')).toBeVisible();
  await expect(coachRegion).toContainText('Band 6,5/9');
  await expect(coachRegion).not.toContainText('/100');
  await expect(coachRegion.locator('figure svg')).toHaveCount(0);

  // ThresholdSparkChart lives in Mục tiêu tab and shades BELOW target line (rect y >= line y1)
  await coachRegion.getByRole('tab', { name: 'Mục tiêu', exact: true }).click();
  const chartGeometry = await coachRegion.locator('figure svg').evaluate((svg) => {
    const rect = svg.querySelector('rect');
    const line = svg.querySelector('line');
    return {
      rectY: Number(rect?.getAttribute('y') ?? '-1'),
      lineY: Number(line?.getAttribute('y1') ?? '-1'),
    };
  });
  expect(chartGeometry.rectY).toBeGreaterThanOrEqual(chartGeometry.lineY - 0.1);
  await page.keyboard.press('Escape');
  await expect(coachRegion).toHaveCount(0);

  // >3 pending assignments: all 5 shown (not capped at 3)
  await expect(page.getByRole('region', { name: 'Bài tập cần làm', exact: true })).toContainText(
    '5',
  );
  await expect(page.locator('.task-link')).toHaveCount(5);

  // 0-credit enrollment does not display fake "0/1 buổi" and heatmap card preserves IELTS rubric readout
  const perfRegion = page.getByRole('region', { name: 'Hiệu suất học tập', exact: true });
  await expect(perfRegion.getByTestId('learner-activity-heatmap')).toBeVisible();
  await expect(perfRegion.locator('[aria-live="polite"]')).not.toContainText('0/1');
  await expect(perfRegion.locator('[aria-live="polite"]')).toContainText('Band 6,5/9');
  await expect(
    page.getByRole('region', { name: 'Số buổi học', exact: true }).locator('.balance-main dd'),
  ).toHaveText('0');

  // Onboarding gate active: exactly ONE link named 'Đặt buổi đánh giá đầu vào'
  onboardingStatus = 'awaiting_diagnostic';
  creditAvailable = 2;
  await page.reload();
  await expect(
    page.getByRole('link', { name: 'Đặt buổi đánh giá đầu vào', exact: true }),
  ).toHaveCount(1);

  // Error recovery for /progress, /ai-practice/recommendations, and upcoming in Lịch 1–1 & Lịch học tabs
  onboardingStatus = 'ready';
  failProgress = true;
  failRecs = true;
  failUpcoming = true;
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Tải lại dữ liệu năng lực', exact: true }),
  ).toBeVisible();

  await perfRegion.getByRole('tab', { name: 'Lịch 1–1', exact: true }).click();
  await expect(perfRegion.getByText(/Không tải được buổi học sắp tới/)).toHaveCount(1);
  const trackerRegion = page.getByRole('region', { name: 'Theo dõi học tập', exact: true });
  await trackerRegion.getByRole('tab', { name: 'Lịch học', exact: true }).click();
  await expect(trackerRegion.getByText(/Không tải được buổi học sắp tới/)).toBeVisible();

  failProgress = false;
  failRecs = false;
  failUpcoming = false;
  await perfRegion.getByRole('tab', { name: 'Kỹ năng', exact: true }).click();
  await page.getByRole('button', { name: 'Tải lại dữ liệu năng lực', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Tải lại dữ liệu năng lực', exact: true }),
  ).toHaveCount(0);

  await page.getByTestId('learner-ai-fab').click();
  await expect(page.getByRole('button', { name: 'Tải lại gợi ý AI', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Tải lại gợi ý AI', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Tải lại gợi ý AI', exact: true })).toHaveCount(0);
  await expect(coachRegion).toContainText('Band 6,5/9');

  // Baseline-only assessment (latest === null) still computes official IELTS band via baseline.scores
  baselineOnlyProgress = true;
  await page.reload();
  await expect(coachRegion).toContainText('Band 6/9');
});

test('LearnerDashboard tracker badges keep clean separation from percentage readout and align progress bars across viewports', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 'student');
  await page.route('**/api/v1/assignments**', async (route) => {
    await route.fulfill({
      json: {
        items: [
          {
            id: '00000000-0000-4000-8000-000000000711',
            enrollment_id: enrollmentId,
            title: 'Luyện nói: Trình bày đề xuất kèm lý do',
            instructions: 'Nộp bản ghi âm.',
            due_at: '2026-10-27T11:00:00Z',
            action_due_at: '2026-10-27T11:00:00Z',
            submission_state: 'not_submitted',
            focus_skill: 'speaking',
            created_at: '2026-10-22T00:00:00Z',
          },
          {
            id: '00000000-0000-4000-8000-000000000712',
            enrollment_id: enrollmentId,
            title: 'Viết: Tóm tắt cuộc họp nhóm dự án',
            instructions: 'Chỉnh sửa bài viết.',
            due_at: '2026-10-28T11:00:00Z',
            action_due_at: '2026-10-28T11:00:00Z',
            submission_state: 'revision_requested',
            focus_skill: 'writing',
            created_at: '2026-10-22T00:00:00Z',
          },
          {
            id: '00000000-0000-4000-8000-000000000713',
            enrollment_id: enrollmentId,
            title: 'Nói: Phản biện tình huống quá hạn',
            instructions: 'Nộp bổ sung.',
            due_at: '2026-10-20T11:00:00Z',
            action_due_at: '2026-10-20T11:00:00Z',
            submission_state: 'not_submitted',
            focus_skill: 'speaking',
            created_at: '2026-10-18T00:00:00Z',
          },
          {
            id: '00000000-0000-4000-8000-000000000714',
            enrollment_id: enrollmentId,
            title: 'Viết: Sửa báo cáo dự án quá hạn',
            instructions: 'Cập nhật lại bản sửa.',
            due_at: '2026-10-21T11:00:00Z',
            action_due_at: '2026-10-21T11:00:00Z',
            submission_state: 'revision_expired',
            focus_skill: 'writing',
            created_at: '2026-10-18T00:00:00Z',
          },
          {
            id: '00000000-0000-4000-8000-000000000715',
            enrollment_id: enrollmentId,
            title: 'Nghe: Trao đổi về kế hoạch dự án',
            instructions: 'Nghe và tóm tắt.',
            due_at: '2026-10-26T11:00:00Z',
            action_due_at: '2026-10-26T11:00:00Z',
            submission_state: 'submitted',
            focus_skill: 'listening',
            created_at: '2026-10-21T00:00:00Z',
          },
          {
            id: '00000000-0000-4000-8000-000000000716',
            enrollment_id: enrollmentId,
            title: 'Đọc hiểu: Email công việc',
            instructions: 'Đọc và trả lời câu hỏi.',
            due_at: '2026-10-23T11:00:00Z',
            action_due_at: '2026-10-23T11:00:00Z',
            submission_state: 'reviewed',
            focus_skill: 'reading',
            created_at: '2026-10-20T00:00:00Z',
          },
        ],
        next_cursor: null,
      },
    });
  });

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');

  const trackerRegion = page.getByRole('region', { name: 'Theo dõi học tập', exact: true });
  await trackerRegion.getByTestId('tracker-expand-btn').click();
  await expect(trackerRegion.locator('.fleet-row-wrap a')).toHaveCount(6);

  const measureRows = () =>
    trackerRegion.evaluate((region) =>
      Array.from(region.querySelectorAll<HTMLElement>('.fleet-row-wrap a')).map((row) => {
        const title = row.querySelector<HTMLElement>('span.truncate');
        const progress = row.querySelector<HTMLElement>('[role="progressbar"]');
        const pct = progress?.nextElementSibling as HTMLElement | null;
        const badge = row.querySelector<HTMLElement>('[data-slot="badge"]');
        const titleRect = title?.getBoundingClientRect();
        const progRect = progress?.getBoundingClientRect();
        const pctRect = pct?.getBoundingClientRect();
        const badgeRect = badge?.getBoundingClientRect();
        return {
          label: badge?.textContent?.trim() ?? '',
          pctText: pct?.textContent?.trim() ?? '',
          badgeLeft: badgeRect?.left ?? 0,
          pctRight: pctRect?.right ?? 0,
          pctOverflow: pct ? pct.scrollWidth - pct.clientWidth : 0,
          progLeft: progRect?.left ?? 0,
          progRight: progRect?.right ?? 0,
          progWidth: progRect?.width ?? 0,
          titleWidth: titleRect?.width ?? 0,
        };
      }),
    );

  for (const [width, height, scrollbarCases, minBarWidth] of [
    [640, 800, [0], 80],
    [768, 1024, [0], 80],
    [1024, 768, [0, 15], 30],
    [1280, 800, [0], 80],
    [1440, 900, [0], 80],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const extraScrollbarPx of scrollbarCases) {
      await page.evaluate((px) => {
        const main = document.querySelector<HTMLElement>('main#main');
        if (main) main.style.paddingRight = px > 0 ? `calc(1.5rem + ${px}px)` : '';
      }, extraScrollbarPx);

      const rows = await measureRows();

      expect(rows.map((r) => r.label).sort()).toEqual(
        ['Chưa nộp', 'Chờ chấm', 'Cần sửa bài', 'Quá hạn', 'Quá hạn sửa', 'Đã xong'].sort(),
      );
      const minProgLeft = Math.min(...rows.map((r) => r.progLeft));
      const maxProgLeft = Math.max(...rows.map((r) => r.progLeft));
      const minProgRight = Math.min(...rows.map((r) => r.progRight));
      const maxProgRight = Math.max(...rows.map((r) => r.progRight));
      expect(maxProgLeft - minProgLeft).toBeLessThanOrEqual(1);
      expect(maxProgRight - minProgRight).toBeLessThanOrEqual(1);

      for (const row of rows) {
        expect(
          row.badgeLeft - row.pctRight,
          `${row.label} badge clearance at ${width}px (+${extraScrollbarPx}px)`,
        ).toBeGreaterThanOrEqual(6);
        expect(row.pctOverflow, `${row.pctText} overflow at ${width}px`).toBeLessThanOrEqual(0.5);
        expect(row.progWidth, `${row.label} bar width at ${width}px`).toBeGreaterThanOrEqual(
          minBarWidth,
        );
        expect(row.titleWidth).toBeGreaterThanOrEqual(width === 1024 ? 150 : 180);
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
    }
    await page.evaluate(() => {
      const main = document.querySelector<HTMLElement>('main#main');
      if (main) main.style.paddingRight = '';
    });
  }

  // WCAG 1.4.4 Resize Text: rem-scaled container queries keep 0px drift and readable titles at 125%–200%
  for (const zoomPct of [125, 150, 200] as const) {
    await page.evaluate((pct) => {
      document.documentElement.style.fontSize = `${pct}%`;
    }, zoomPct);
    for (const [width, height, expectVisibleBar] of [
      [1024, 768, false],
      [1440, 900, zoomPct <= 150],
    ] as const) {
      await page.setViewportSize({ width, height });
      const rows = await measureRows();
      if (expectVisibleBar) {
        const minProgLeft = Math.min(...rows.map((r) => r.progLeft));
        const maxProgLeft = Math.max(...rows.map((r) => r.progLeft));
        expect(
          maxProgLeft - minProgLeft,
          `zoom ${zoomPct}% drift at ${width}px`,
        ).toBeLessThanOrEqual(1);
        for (const row of rows) {
          expect(
            row.badgeLeft - row.pctRight,
            `zoom ${zoomPct}% ${row.label} clearance at ${width}px`,
          ).toBeGreaterThanOrEqual(6);
          expect(row.progWidth, `zoom ${zoomPct}% bar width at ${width}px`).toBeGreaterThanOrEqual(
            40,
          );
          expect(
            row.pctOverflow,
            `zoom ${zoomPct}% pct overflow at ${width}px`,
          ).toBeLessThanOrEqual(0.5);
        }
      }
      for (const row of rows) {
        expect(
          row.titleWidth,
          `zoom ${zoomPct}% ${row.label} title width at ${width}px`,
        ).toBeGreaterThanOrEqual(150);
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        `zoom ${zoomPct}% overflow at ${width}px`,
      ).toBe(true);
    }
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });

  for (const mobileWidth of [390, 320]) {
    await page.setViewportSize({ width: mobileWidth, height: 844 });
    const rows = await measureRows();
    for (const row of rows) {
      expect(row.titleWidth, `mobile title width at ${mobileWidth}px`).toBeGreaterThanOrEqual(100);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
      `mobile overflow at ${mobileWidth}px`,
    ).toBe(true);
  }
});

test('Staff SidebarTrigger exposes aria-expanded and aria-controls matching the sidebar element', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 'admin');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin');
  await expect(
    page.getByRole('heading', { name: 'Tổng quan trung tâm', exact: true }),
  ).toBeVisible();

  const trigger = page.locator('button[data-slot="sidebar-trigger"]');
  const controlsId = await trigger.getAttribute('aria-controls');
  expect(controlsId).toBeTruthy();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator(`aside#${controlsId}`)).toBeVisible();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('Billing refunds & webhook inbox preserve non-CI selectors, handle Backspace/quote errors, and escape VERSION_CONFLICT modals', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const refundId = '00000000-0000-4000-8000-000000000801';
  const eventId = '00000000-0000-4000-8000-000000000802';
  let failQuoteFor2 = true;
  let refundVersion = 1;
  let webhookVersion = 1;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.admin });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/students/' + studentId)
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: users.student.display_name,
          contact: null,
          target_description: 'IELTS 7.0',
          version: 1,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/payment-order-quote')
      return route.fulfill({
        json: {
          available: true,
          can_choose_credit_units: true,
          enrollment_id: enrollmentId,
          credit_units: 4,
          amount_vnd: 1_200_000,
          unit_price_vnd: 300_000,
          min_credit_units: 1,
          max_credit_units: 40,
          default_credit_units: 4,
          blocked_code: null,
          reason: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/credit-ledger')
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 4, reserved: 0, consumed: 1 },
          detailed_totals: { available: 4, lesson_reserved: 0, refund_held: 1, consumed: 1 },
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/credit-lots')
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          balance: { available: 4, lesson_reserved: 0, refund_held: 1, consumed: 1, refunded: 0 },
          legacy_blocked: false,
          lots: [
            {
              id: '00000000-0000-4000-8000-000000000810',
              payment_id: '00000000-0000-4000-8000-000000000811',
              payment_version: 1,
              payment_reference: 'PAY-FIFO-1',
              total_units: 6,
              remaining_units: 4,
              held_units: 1,
              refunded_units: 0,
              amount_vnd: 1_800_000,
              lot_source: 'confirmed_payment',
              created_at: '2026-10-05T08:00:00Z',
            },
          ],
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/refund-quote') {
      const units = Number(url.searchParams.get('units') ?? '1');
      if (units === 2 && failQuoteFor2) {
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      }
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          requested_units: units,
          max_refundable_units: 4,
          amount_vnd: units * 300_000,
          allocations: [
            {
              lot_id: '00000000-0000-4000-8000-000000000810',
              units,
              amount_vnd: units * 300_000,
            },
          ],
        },
      });
    }
    if (path === '/refund-requests' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          items: [
            {
              id: refundId,
              enrollment_id: enrollmentId,
              units: 1,
              amount_vnd: 300_000,
              status: 'pending',
              reason: 'Đổi kế hoạch học',
              version: refundVersion,
              created_at: '2026-10-20T09:00:00Z',
              allocations: [
                {
                  lot_id: '00000000-0000-4000-8000-000000000810',
                  units: 1,
                  amount_vnd: 300_000,
                },
              ],
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/refund-requests/${refundId}/approvals` && req.method() === 'POST') {
      refundVersion += 1;
      return route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT' } });
    }
    if (path === '/billing/webhook-events' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          items: [
            {
              id: eventId,
              provider: 'vietqr_sandbox',
              provider_tx_id: 'TX-UNMATCHED-999',
              account_number: '0000123456789',
              amount_vnd: 600_000,
              transfer_content: 'Khong ro ma',
              occurred_at: '2026-10-21T09:00:00Z',
              status: 'needs_review',
              exception_code: 'ORDER_NOT_FOUND',
              order_id: null,
              reconciliation_note: null,
              version: webhookVersion,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/billing/webhook-events/${eventId}/resolutions` && req.method() === 'POST') {
      webhookVersion += 1;
      return route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT' } });
    }
    if (path === '/payment-records' || path === '/payment-orders')
      return route.fulfill({ json: { items: [], next_cursor: null } });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/admin/thanh-toan?ho-so=${enrollmentId}#hoan-tien`);

  // Non-CI selectors preserved: .balance-chip in refunds + .list-row in webhook inbox
  const refundsRegion = page.getByRole('region', {
    name: 'Hoàn tiền theo thứ tự FIFO',
    exact: true,
  });
  await expect(
    refundsRegion.locator('.balance-chip', { hasText: 'Buổi còn lại' }).locator('dd'),
  ).toHaveText('4');

  // Backspace-empty numeric input stays editable & disables submit inside create refund dialog
  await refundsRegion.getByRole('button', { name: 'Tạo yêu cầu hoàn tiền', exact: true }).click();
  const createDialog = page.getByRole('dialog', {
    name: 'Dự tính & gửi yêu cầu hoàn tiền',
    exact: true,
  });
  await expect(createDialog).toBeVisible();
  const unitsInput = createDialog.getByLabel('Số buổi muốn hoàn', { exact: true });
  await createDialog.getByLabel('Lý do hoàn tiền', { exact: true }).fill('Kiểm thử hoàn tiền');
  await unitsInput.fill('');
  await expect(unitsInput).toHaveValue('');
  await expect(
    createDialog.getByRole('button', { name: 'Gửi yêu cầu hoàn tiền', exact: true }),
  ).toBeDisabled();

  // quoteLoad failure shows retry UI & keeps submit disabled until retry succeeds
  await unitsInput.fill('2');
  await expect(createDialog.getByRole('button', { name: 'Thử lại', exact: true })).toBeVisible();
  await expect(
    createDialog.getByRole('button', { name: 'Gửi yêu cầu hoàn tiền', exact: true }),
  ).toBeDisabled();
  failQuoteFor2 = false;
  await createDialog.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(createDialog).toContainText('600.000');
  await expect(
    createDialog.getByRole('button', { name: 'Gửi yêu cầu hoàn tiền', exact: true }),
  ).toBeEnabled();
  await createDialog.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(createDialog).toHaveCount(0);

  // Stale VERSION_CONFLICT in refund approval modal closes modal cleanly & shows panel notice
  await refundsRegion.getByRole('button', { name: 'Duyệt hoàn tiền', exact: true }).click();
  const approveModal = page.getByRole('dialog', { name: 'Duyệt yêu cầu hoàn tiền', exact: true });
  await approveModal.getByLabel('Lý do / Ghi chú', { exact: true }).fill('Duyệt kiểm thử');
  await approveModal.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await expect(approveModal).toHaveCount(0);
  await expect(refundsRegion.getByRole('alert')).toContainText('phiên bản mới nhất');

  await page.goto(`/admin/thanh-toan?ho-so=${enrollmentId}#doi-soat`);
  const inboxRegion = page.getByRole('region', {
    name: 'Hộp thư đối soát chuyển khoản',
    exact: true,
  });
  const webhookRow = inboxRegion.locator('.list-row', { hasText: 'TX-UNMATCHED-999' });
  await expect(webhookRow).toBeVisible();

  // Stale VERSION_CONFLICT in webhook ignore modal closes modal cleanly & shows panel notice
  await webhookRow.getByRole('button', { name: 'Bỏ qua', exact: true }).click();
  const ignoreModal = page.getByRole('dialog', { name: 'Bỏ qua giao dịch webhook', exact: true });
  await ignoreModal.getByLabel('Lý do bỏ qua', { exact: true }).fill('Không liên quan');
  await ignoreModal.getByRole('button', { name: 'Xác nhận bỏ qua', exact: true }).click();
  await expect(ignoreModal).toHaveCount(0);
  await expect(inboxRegion.getByRole('alert')).toContainText('phiên bản mới nhất');
});

test('External links keep exact accessible name + description, LessonAgenda recovers from !latest conflict, and AI poller survives sibling typing + resets RejectReasonModal', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const submissionId = '00000000-0000-4000-8000-000000000820';
  const aiJobId = '00000000-0000-4000-8000-000000000821';
  let agendaGetFail = false;
  let aiPollCount = 0;
  let aiJobSucceeded = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.teacher });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/lessons/' + lessonId)
      return route.fulfill({
        json: {
          ...sampleLesson,
          actions: { can_edit_meeting: true, can_complete: false, can_edit_notes: false },
        },
      });
    if (path === '/students/' + studentId)
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: users.student.display_name,
          contact: null,
          target_description: 'IELTS 7.0',
          version: 1,
        },
      });
    if (path === `/lessons/${lessonId}/agenda` && req.method() === 'GET') {
      if (agendaGetFail) {
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      }
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          focus_prompt: 'Luyện phát âm',
          warmup_tasks: 'Đọc 5 câu mẫu',
          student_questions: '',
          version: 2,
          can_edit_focus: true,
          can_edit_questions: false,
          updated_at: '2026-10-24T08:00:00Z',
        },
      });
    }
    if (path === `/lessons/${lessonId}/agenda` && req.method() === 'PUT') {
      agendaGetFail = true;
      return route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT' } });
    }
    if (
      path === `/lessons/${lessonId}/learning-goals` ||
      path === `/assignments/${assignmentId}/learning-goals`
    ) {
      return route.fulfill({
        json: {
          items: [],
          available_items: [],
          can_edit: false,
          plan_id: null,
        },
      });
    }
    if (path === `/enrollments/${enrollmentId}/teaching-context`) {
      return route.fulfill({
        json: {
          mentor_name: users.teacher.display_name,
          target_description: 'IELTS 7.0',
          current_plan: null,
          latest_assessment: null,
          recent_lessons: [],
          recent_practice_summary: {
            total_sessions: 0,
            completed_sessions: 0,
            due_review_count: 0,
            mastered_review_count: 0,
            skill_breakdown: [],
            recurring_error_categories: [],
            recent_sessions: [],
          },
        },
      });
    }
    if (path === `/assignments/${assignmentId}`) {
      return route.fulfill({
        json: {
          id: assignmentId,
          enrollment_id: enrollmentId,
          title: 'Bài luận Task 2',
          instructions: 'Viết 250 từ',
          due_at: '2026-10-28T11:00:00Z',
          action_due_at: '2026-10-28T11:00:00Z',
          submission_state: 'submitted',
          focus_skill: 'writing',
          created_at: '2026-10-22T00:00:00Z',
        },
      });
    }
    if (path === `/assignments/${assignmentId}/submission`) {
      return route.fulfill({
        json: {
          id: submissionId,
          assignment_id: assignmentId,
          answer_text: 'Public transport reduces traffic congestion in big cities.',
          answer_url: 'https://docs.example.invalid/essay',
          score: null,
          feedback: '',
          reviewed_at: null,
          revision_request_id: null,
          revision_instructions: null,
          revision_due_at: null,
          version: 1,
          updated_at: '2026-10-24T09:00:00Z',
        },
      });
    }
    if (path === `/assignments/${assignmentId}/submission-attempts`) {
      return route.fulfill({ json: { items: [], next_cursor: null, can_review: true } });
    }
    if (path === `/enrollments/${enrollmentId}/ai-consent`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          allowed: true,
          version: 1,
          updated_at: '2026-10-01T00:00:00Z',
        },
      });
    }
    const baseJob = {
      id: aiJobId,
      enrollment_id: enrollmentId,
      assignment_id: assignmentId,
      task_kind: 'writing_review',
      status: aiJobSucceeded ? 'succeeded' : 'running',
      provider: 'mock',
      model: 'mock-v1',
      version: aiJobSucceeded ? 2 : 1,
      input_payload: {
        rubric_version: 'general-comm-v1',
        submission: { version: 1 },
      },
      output_payload: aiJobSucceeded
        ? {
            task_kind: 'writing_review',
            band_score: null,
            assignment_score_percent: 82,
            suggested_score: 82,
            suggested_feedback: 'Ý tưởng rõ ràng.',
            unit_label: 'điểm',
            scale_note: 'Thang 0–100',
            criterion_scores: [],
            strengths: ['Mạch lạc'],
            improvements: ['Thêm ví dụ'],
          }
        : null,
      decision: null,
      created_at: '2026-10-24T09:30:00Z',
      updated_at: '2026-10-24T09:30:00Z',
    };
    if (path === '/ai-jobs' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          items: [baseJob],
          next_cursor: null,
          execution_mode: 'live',
          ai_enabled: true,
          used_today: 1,
          daily_limit: 20,
        },
      });
    }
    if (path === `/ai-jobs/${aiJobId}` && req.method() === 'GET') {
      aiPollCount += 1;
      if (!aiJobSucceeded && aiPollCount <= 4) {
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      }
      aiJobSucceeded = true;
      return route.fulfill({
        json: {
          ...baseJob,
          status: 'succeeded',
          version: 2,
          output_payload: {
            task_kind: 'writing_review',
            band_score: null,
            assignment_score_percent: 82,
            suggested_score: 82,
            suggested_feedback: 'Ý tưởng rõ ràng.',
            unit_label: 'điểm',
            scale_note: 'Thang 0–100',
            criterion_scores: [],
            strengths: ['Mạch lạc'],
            improvements: ['Thêm ví dụ'],
          },
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Lesson workbench: exact accessible name + aria-describedby new-tab description + LessonAgenda !latest conflict recovery
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/teacher/buoi-hoc/${lessonId}`);
  const meetingLink = page.getByRole('link', { name: 'Mở liên kết buổi học', exact: true });
  await expect(meetingLink).toBeVisible();
  await expect(meetingLink).toHaveAccessibleDescription('Mở trong tab mới');

  await page.getByRole('button', { name: 'Chuẩn bị nội dung buổi học', exact: true }).click();
  await page.getByLabel('Trọng tâm buổi học', { exact: true }).fill('Bản nháp có xung đột');
  await page.getByRole('button', { name: 'Lưu chuẩn bị', exact: true }).click();
  const reloadLatestBtn = page.getByRole('button', {
    name: 'Tải lại nội dung mới nhất',
    exact: true,
  });
  await expect(reloadLatestBtn).toBeVisible();
  agendaGetFail = false;
  await reloadLatestBtn.click();
  await expect(page.getByRole('button', { name: 'Nạp nội dung mới', exact: true })).toBeVisible();

  // 2. Assignment detail: external link description + AI poller error/retry while typing + RejectReasonModal state reset
  await page.goto(`/teacher/hoc-vien/bai-tap/${assignmentId}`);
  const answerLink = page.getByRole('link', { name: 'Mở liên kết bài làm', exact: true });
  await expect(answerLink).toBeVisible();
  await expect(answerLink).toHaveAccessibleDescription('Mở trong tab mới');

  // Typing in sibling textarea does not reset/abort poller; poller surfaces retry after transient errors
  await page.getByLabel('Nhận xét', { exact: true }).fill('Giáo viên đang gõ nhận xét');
  const aiPanel = page.locator('.ai-assistant-panel');
  const retryPollBtn = aiPanel.getByRole('button', { name: 'Thử lại', exact: true });
  await expect(retryPollBtn).toBeVisible({ timeout: 10000 });
  await retryPollBtn.click();
  await expect(aiPanel.getByText('Điểm đề xuất: 82/100')).toBeVisible();

  // Open RejectReasonModal, type a reason, close it, reopen -> state must be cleared
  await aiPanel.getByRole('button', { name: 'Từ chối gợi ý', exact: true }).click();
  const rejectDialog = page.getByRole('dialog', { name: 'Từ chối gợi ý AI', exact: true });
  await rejectDialog.getByLabel('Lý do từ chối', { exact: true }).fill('Nháp lý do cũ');
  await rejectDialog.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(rejectDialog).toHaveCount(0);
  await aiPanel.getByRole('button', { name: 'Từ chối gợi ý', exact: true }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Từ chối gợi ý AI', exact: true })
      .getByLabel('Lý do từ chối', {
        exact: true,
      }),
  ).toHaveValue('');
});

test('Practice shadcn Tabs support Arrow keyboard switching & session key reset, and EnrollmentSetup bypasses stale loadTeachers cache', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sessionAId = '00000000-0000-4000-8000-000000000831';
  const sessionBId = '00000000-0000-4000-8000-000000000832';
  const writingRubric = {
    version: 'general-comm-v1',
    title: 'General Communication v1',
    scale_min: 0,
    scale_max: 100,
    unit_label: 'điểm',
  };
  const sessionA = {
    id: sessionAId,
    enrollment_id: enrollmentId,
    skill: 'writing',
    mode: 'skill_practice',
    difficulty_band: 'core',
    writing_task_type: 'general_writing',
    speaking_part_kind: null,
    topic_title: 'Phiên viết A',
    status: 'in_progress',
    resolved_rubric: writingRubric,
    prompt_payload: {
      skill: 'writing',
      topic_title: 'Phiên viết A',
      difficulty_band: 'core',
      writing_task_type: 'general_writing',
      prompt_title: 'Topic A',
      prompt_text: 'Write about topic A.',
      chart_notes: null,
      checklist_hints: [],
      target_word_range: { min: 10, max: 120 },
    },
    version: 2,
    created_at: '2026-10-23T09:00:00Z',
    attempts: [
      {
        id: '00000000-0000-4000-8000-000000000833',
        attempt_number: 1,
        status: 'succeeded',
        submission_payload: { essay_text: 'First draft A' },
        ai_feedback_payload: {
          kind: 'writing_feedback',
          rubric_version: 'general-comm-v1',
          writing_task_type: 'general_writing',
          overall_score: 70,
          score_percent: 70,
          unit_label: 'điểm',
          scale_min: 0,
          scale_max: 100,
          criterion_scores: [],
          strengths: ['Ý chính lượt 1'],
          errors: [],
          next_steps: ['Thêm ví dụ lượt 1'],
          overall_comment: 'Nhận xét lượt một',
          previous_score: null,
          delta_from_previous: null,
        },
        error_code: null,
        created_at: '2026-10-23T09:05:00Z',
        updated_at: '2026-10-23T09:05:00Z',
      },
      {
        id: '00000000-0000-4000-8000-000000000834',
        attempt_number: 2,
        status: 'succeeded',
        submission_payload: { essay_text: 'Second draft A' },
        ai_feedback_payload: {
          kind: 'writing_feedback',
          rubric_version: 'general-comm-v1',
          writing_task_type: 'general_writing',
          overall_score: 86,
          score_percent: 86,
          unit_label: 'điểm',
          scale_min: 0,
          scale_max: 100,
          criterion_scores: [],
          strengths: ['Ý chính lượt 2'],
          errors: [],
          next_steps: ['Tinh chỉnh từ vựng lượt 2'],
          overall_comment: 'Nhận xét lượt hai',
          previous_score: 70,
          delta_from_previous: 16,
        },
        error_code: null,
        created_at: '2026-10-23T09:15:00Z',
        updated_at: '2026-10-23T09:15:00Z',
      },
    ],
  };
  const sessionB = {
    ...sessionA,
    id: sessionBId,
    topic_title: 'Phiên viết B',
    status: 'ready',
    prompt_payload: {
      ...sessionA.prompt_payload,
      topic_title: 'Phiên viết B',
      prompt_title: 'Topic B',
    },
    attempts: [],
  };

  let roleMode: 'student' | 'admin' = 'student';
  let teacherActive = true;
  let teacherFetches = 0;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users[roleMode] });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments' && req.method() === 'GET')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments' && req.method() === 'POST') {
      teacherActive = false;
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/enrollments/${enrollmentId}/ai-consent`)
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          allowed: true,
          version: 1,
          updated_at: '2026-10-01T00:00:00Z',
        },
      });
    if (path === '/ai-practice/recommendations')
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          practice_access: 'full',
          ai_enabled: true,
          execution_mode: 'live',
          daily_used: 1,
          daily_limit: 10,
          audio_mode: 'browser_only',
          resolved_rubric: writingRubric,
          due_review_count: 0,
          mastered_review_count: 0,
          weakest_skills: [],
          active_goals: [],
          recent_errors: [],
          recent_takeaways: [],
          recommendations: [],
        },
      });
    if (path === '/ai-practice/sessions')
      return route.fulfill({ json: { items: [sessionA, sessionB], next_cursor: null } });
    if (path === `/ai-practice/sessions/${sessionAId}`) return route.fulfill({ json: sessionA });
    if (path === `/ai-practice/sessions/${sessionBId}`) return route.fulfill({ json: sessionB });
    if (path === '/ai-practice/review-cards')
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          summary: {
            due_count: 0,
            mastered_count: 0,
            box_counts: { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    if (path === '/users')
      return route.fulfill({ json: { items: [users.student], next_cursor: null } });
    if (path === '/courses')
      return route.fulfill({
        json: {
          items: [
            {
              id: sampleEnrollment.course_id,
              code: 'IELTS-1',
              title: 'IELTS 1–1',
              package_units: 12,
              price_vnd: 9_600_000,
              onboarding_policy: 'flexible',
              active: true,
              version: 1,
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/teachers') {
      teacherFetches += 1;
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000199',
              display_name: 'Giáo viên Dự phòng',
              timezone: 'Asia/Ho_Chi_Minh',
              bio: null,
            },
            ...(teacherActive
              ? [
                  {
                    id: teacherId,
                    display_name: users.teacher.display_name,
                    timezone: 'Asia/Ho_Chi_Minh',
                    bio: null,
                  },
                ]
              : []),
          ],
          next_cursor: null,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Practice Writing shadcn Tabs keyboard navigation + session switch key reset
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/tu-luyen?ho-so=${enrollmentId}&phien=${sessionAId}`);
  const writingWs = page.getByTestId('practice-writing-workspace');
  await expect(writingWs).toBeVisible();
  const tab2 = writingWs.getByRole('tab', { name: 'Lượt 2', exact: true });
  const tab1 = writingWs.getByRole('tab', { name: 'Lượt 1', exact: true });
  await expect(tab2).toHaveAttribute('aria-selected', 'true');
  await expect(writingWs).toContainText('Nhận xét lượt hai');
  await tab2.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tab1).toBeFocused();
  await expect(tab1).toHaveAttribute('aria-selected', 'true');
  await expect(writingWs).toContainText('Nhận xét lượt một');

  // Unsaved draft typed in session A must NOT leak into session B when switching sessions
  await writingWs.getByLabel('Bài viết của bạn', { exact: true }).fill('Draft only for session A');
  await page.goto(`/student/tu-luyen?ho-so=${enrollmentId}&phien=${sessionBId}`);
  await expect(writingWs.getByRole('heading', { name: 'Topic B', exact: true })).toBeVisible();
  await expect(writingWs.getByLabel('Bài viết của bạn', { exact: true })).toHaveValue('');

  // 2. EnrollmentSetup bypasses stale loadTeachers cache on 404 NOT_FOUND reload
  roleMode = 'admin';
  await page.goto(`/admin/ho-so-moi?hoc-vien=${studentId}`);
  await page.getByLabel('Khóa học', { exact: true }).selectOption(sampleEnrollment.course_id);
  await page.getByLabel('Giáo viên phụ trách', { exact: true }).selectOption(teacherId);
  const fetchesBefore = teacherFetches;
  await page.getByRole('button', { name: 'Tạo hồ sơ học', exact: true }).click();
  await expect(
    page.getByText('Giáo viên đã chọn không còn hoạt động', { exact: true }),
  ).toHaveCount(1);
  expect(teacherFetches).toBeGreaterThan(fetchesBefore);
  await expect(page.getByLabel('Giáo viên phụ trách', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
});

test('LearnerBillingConsole 2-column Bento layout, ToggleGroup presets, Sheet receipt, History Tabs, and Refund Collapsible', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));

  const lotId = '00000000-0000-4000-8000-000000000810';
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 1 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/enrollments/' + enrollmentId + '/credit-ledger')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000820',
              kind: 'grant',
              available_delta: 16,
              reserved_delta: 0,
              consumed_delta: 0,
              created_at: '2026-10-01T09:00:00Z',
              lesson_id: null,
            },
          ],
          next_cursor: null,
          totals: { available: 8, reserved: 2, consumed: 6 },
          detailed_totals: { available: 8, lesson_reserved: 2, refund_held: 0, consumed: 6 },
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/payment-order-quote') {
      const units = Number(url.searchParams.get('credit_units') ?? '8');
      return route.fulfill({
        json: {
          available: true,
          can_choose_credit_units: true,
          enrollment_id: enrollmentId,
          credit_units: units,
          amount_vnd: units * 600_000,
          unit_price_vnd: 600_000,
          min_credit_units: 1,
          max_credit_units: 40,
          default_credit_units: 8,
          blocked_code: null,
          reason: null,
        },
      });
    }
    if (path === '/payment-orders')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000830',
              order_code: 'FDQR26102401',
              enrollment_id: enrollmentId,
              credit_units: 16,
              amount_vnd: 9_600_000,
              status: 'paid',
              bank_bin: '970436',
              account_number: '1234567890',
              account_name: 'FLUENTDUO',
              transfer_content: 'FDQR26102401',
              qr_payload: '000201010212',
              paid_at: '2026-10-01T09:00:00Z',
              expires_at: '2026-10-25T10:00:00Z',
              can_cancel: false,
              version: 2,
              created_at: '2026-10-01T08:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/payment-records')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000840',
              enrollment_id: enrollmentId,
              amount_vnd: 4_800_000,
              credit_units: 8,
              method: 'bank_transfer',
              status: 'pending',
              reference: 'FD-PAY-20261023',
              created_at: '2026-10-23T08:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/credit-lots')
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          balance: { available: 8, lesson_reserved: 2, refund_held: 0, consumed: 6, refunded: 0 },
          legacy_blocked: false,
          lots: [
            {
              id: lotId,
              payment_id: '00000000-0000-4000-8000-000000000811',
              payment_version: 1,
              payment_reference: 'FD-PAY-20261001',
              total_units: 16,
              remaining_units: 8,
              held_units: 0,
              refunded_units: 0,
              amount_vnd: 9_600_000,
              lot_source: 'confirmed_payment',
              created_at: '2026-10-01T09:00:00Z',
            },
          ],
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/refund-quote') {
      const units = Number(url.searchParams.get('units') ?? '1');
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          requested_units: units,
          max_refundable_units: 8,
          amount_vnd: units * 600_000,
          allocations: [{ lot_id: lotId, units, amount_vnd: units * 600_000 }],
        },
      });
    }
    if (path === '/refund-requests')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000850',
              enrollment_id: enrollmentId,
              units: 1,
              amount_vnd: 600_000,
              status: 'pending',
              reason: 'Thay đổi lịch công tác cần bảo lưu 1 buổi.',
              version: 1,
              created_at: '2026-10-24T08:00:00Z',
              allocations: [{ lot_id: lotId, units: 1, amount_vnd: 600_000 }],
            },
          ],
          next_cursor: null,
        },
      });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/hoc-phi?ho-so=${enrollmentId}`);
  await expect(
    page.getByRole('heading', { name: 'Học phí & hoàn buổi', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Học phí & VietQR', exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Giao dịch ghi nhận', exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);

  // Zero invalid <dl> div > svg and zero overflow at 1440px
  expect(await page.evaluate(() => document.querySelectorAll('dl div > svg').length)).toBe(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);

  await page.screenshot({ path: resolve(folder, 'student-billing-1440.png'), fullPage: true });

  // ToggleGroup preset syncs input & updates payment quote
  const preset12 = page.getByRole('radio', { name: '12 buổi', exact: true });
  await preset12.click();
  await expect(page.getByLabel('Số buổi muốn mua', { exact: true })).toHaveValue('12');
  await expect(
    page.getByRole('region', { name: 'Học phí và mã VietQR', exact: true }),
  ).toContainText('7.200.000');

  // Paid order is compact in history and opens Sheet receipt on click
  await expect(page.getByTestId('vietqr-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).first().click();
  const sheetDialog = page.getByRole('dialog');
  await expect(sheetDialog).toBeVisible();
  await expect(sheetDialog).toHaveAttribute('data-workspace-shell', 'learner');
  await expect(sheetDialog.getByTestId('vietqr-card')).toContainText('FDQR26102401');
  await page.keyboard.press('Escape');
  await expect(sheetDialog).toHaveCount(0);

  // Unified History Tabs switch cleanly to ledger table
  await page.getByRole('tab', { name: 'Biến động', exact: true }).click();
  await expect(page.getByText('Cộng buổi sau thanh toán', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Tất cả', exact: true }).click();

  // Right column Refund card preserves .balance-chip, Collapsible details & empty validation
  const refundsRegion = page.getByRole('region', {
    name: 'Hoàn tiền theo thứ tự FIFO',
    exact: true,
  });
  await expect(
    refundsRegion.locator('.balance-chip', { hasText: 'Buổi còn lại' }).locator('dd'),
  ).toHaveText('8');
  await refundsRegion.getByRole('button', { name: 'Chi tiết phân bổ', exact: true }).click();
  await expect(refundsRegion).toContainText('600.000');

  // Mobile 390px overflow & screenshot check
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({ path: resolve(folder, 'student-billing-390.png'), fullPage: true });
});

test('LearnerScheduleTimetable renders scientific weekly grid, view switch, week nav, mobile strip, and WCAG 2.0 AA', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));

  const completedLessonId = '00000000-0000-4000-8000-000000000109';
  const morningLessonId = '00000000-0000-4000-8000-000000000110';
  const weekLessons = [
    {
      ...sampleLesson,
      id: completedLessonId,
      starts_at: '2026-10-20T12:00:00Z', // Tue 19:00-20:00 GMT+7
      ends_at: '2026-10-20T13:00:00Z',
      status: 'completed',
      lesson_kind: 'regular',
      reschedule_count: 0,
      series_id: null,
      has_notes: true,
      has_feedback: true,
    },
    {
      ...sampleLesson,
      id: morningLessonId,
      starts_at: '2026-10-22T02:00:00Z', // Thu 09:00-10:00 GMT+7
      ends_at: '2026-10-22T03:00:00Z',
      status: 'scheduled',
      lesson_kind: 'regular',
      reschedule_count: 1,
      series_id: null,
      has_notes: false,
      has_feedback: false,
    },
    {
      ...sampleLesson,
      id: lessonId,
      starts_at: '2026-10-25T12:00:00Z', // Sun 19:00-20:00 GMT+7
      ends_at: '2026-10-25T13:00:00Z',
      status: 'scheduled',
      lesson_kind: 'regular',
      reschedule_count: 0,
      series_id: '00000000-0000-4000-8000-000000000555',
      has_notes: false,
      has_feedback: false,
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/teachers')
      return route.fulfill({ json: { items: [users.teacher], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId + '/credit-ledger') {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 8, reserved: 2, consumed: 6 },
        },
      });
    }
    if (path === '/lessons') {
      const fromParam = url.searchParams.get('from') ?? '';
      // Only current week (19/10-25/10) has lessons; adjacent weeks are empty
      const isCurrentWeekRequest = fromParam.startsWith('2026-10-18');
      return route.fulfill({
        json: { items: isCurrentWeekRequest ? weekLessons : [], next_cursor: null },
      });
    }
    if (path === '/lessons/' + lessonId) return route.fulfill({ json: weekLessons[2] });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/lich-hoc?ho-so=${enrollmentId}`);
  await expect(page.getByRole('heading', { name: 'Lịch học', exact: true })).toBeVisible();
  const timetable = page.getByRole('region', { name: 'Thời khóa biểu tuần', exact: true });
  await expect(timetable).toBeVisible();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.locator('[data-workspace-shell] .eyebrow')).toHaveCount(0);

  // Header shows single booking link and clickable available credits link
  await expect(page.getByRole('link', { name: 'Đặt buổi học', exact: true })).toHaveAttribute(
    'href',
    `/student/lich-hoc?ho-so=${enrollmentId}&dat=1`,
  );
  await expect(page.getByText('Còn 8 buổi', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Còn 8 buổi', exact: true })).toHaveAttribute(
    'href',
    `/student/hoc-phi?ho-so=${enrollmentId}`,
  );

  // Semantic table matrix shows column/row headers, Today aria-current, dates, counts, and .pill badges
  await expect(timetable.getByRole('table')).toBeVisible();
  await expect(timetable.locator('th[scope="col"][aria-current="date"]')).toContainText('Thứ 7');
  await expect(timetable.getByRole('rowheader', { name: /Sáng/ })).toBeVisible();
  await expect(timetable.getByRole('rowheader', { name: /Chiều/ })).toBeVisible();
  await expect(timetable.getByRole('rowheader', { name: /Tối/ })).toBeVisible();
  await expect(timetable.getByText('19/10 – 25/10/2026', { exact: true })).toBeVisible();
  await expect(timetable.getByText('3 buổi · 3 giờ', { exact: true })).toBeVisible();
  await expect(timetable.locator('.pill').filter({ hasText: 'Lịch hàng tuần' })).toBeVisible();
  await expect(timetable.locator('.pill').filter({ hasText: 'Đã đổi lịch (1)' })).toBeVisible();
  await expect(timetable.locator('.pill.positive').filter({ hasText: 'Đã đặt' })).toHaveCount(0);
  await expect(timetable.getByText('Đã đặt (2)', { exact: true })).toBeVisible();
  await expect(timetable.getByText('Đã hoàn thành (1)', { exact: true })).toBeVisible();
  expect(
    await contrastRatio(timetable.getByRole('button', { name: 'Tuần này', exact: true })),
  ).toBeGreaterThanOrEqual(4.5);

  // WCAG 2.0 AA contrast, zero overflow, zero clipped/truncated badges on desktop 1440 and 1024
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(async () => {
        const vw = await page.evaluate(() => document.documentElement.clientWidth);
        return page.evaluate((w) => document.documentElement.scrollWidth <= w, vw);
      })
      .toBe(true)
      .catch(async (err) => {
        const culprits = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          return Array.from(document.querySelectorAll('body *'))
            .filter((el) => el.getBoundingClientRect().right > vw + 1)
            .slice(0, 10)
            .map((el) => ({
              tag: el.tagName,
              cls: String(el.className || '').slice(0, 80),
              txt: (el.textContent || '').trim().slice(0, 40),
              right: Math.round(el.getBoundingClientRect().right),
              sw: document.documentElement.scrollWidth,
              vw,
            }));
        });
        throw new Error(`Overflow at ${width}px: ${JSON.stringify(culprits)} — ${String(err)}`);
      });
    expect(await contrastRatio(page.getByRole('heading', { level: 1 }))).toBeGreaterThanOrEqual(
      4.5,
    );
    const badgeIssues = await timetable.evaluate((root) => {
      let issues = 0;
      for (const link of root.querySelectorAll('a')) {
        const linkRect = link.getBoundingClientRect();
        for (const badge of link.querySelectorAll('[data-slot="badge"]')) {
          const rect = badge.getBoundingClientRect();
          if (rect.right > linkRect.right + 1) issues += 1;
          if (badge.scrollWidth > badge.clientWidth + 1) issues += 1;
        }
      }
      return issues;
    });
    expect(badgeIssues, `clipped or truncated badges inside timetable blocks at ${width}px`).toBe(
      0,
    );
    await page.screenshot({
      path: resolve(folder, `student-schedule-${width}.png`),
      fullPage: true,
    });
  }

  // View toggle switches cleanly to List mode (including both meeting + notes cues) and back
  await page.setViewportSize({ width: 1440, height: 900 });
  await timetable.getByRole('radio', { name: 'Danh sách', exact: true }).click();
  await expect(timetable.getByRole('link', { name: 'Xem buổi học', exact: true })).toHaveCount(3);
  await expect(timetable.getByText('Có phòng học', { exact: true }).first()).toBeVisible();
  await expect(timetable.getByText('Có ghi chú', { exact: true })).toBeVisible();
  await page.screenshot({
    path: resolve(folder, 'student-schedule-list-1440.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Giải thích: Lịch học', exact: true }).click();
  const infoPopover = page.locator('[data-slot="popover-content"]');
  await expect(infoPopover).toBeVisible();
  await expect(infoPopover).toHaveAttribute('data-workspace-shell', 'learner');
  await expect(infoPopover).toHaveCSS('color', 'rgb(28, 25, 23)');
  await page.keyboard.press('Escape');
  await timetable.getByRole('radio', { name: 'Thời khóa biểu', exact: true }).click();
  await expect(timetable.getByRole('rowheader', { name: /Sáng/ })).toBeVisible();

  // Week navigation syncs ?tuan=, shows empty state, then Tuần này clears ?tuan=
  await timetable.getByRole('button', { name: 'Tuần sau', exact: true }).click();
  await expect(page).toHaveURL(/tuan=2026-10-26/);
  await expect(timetable.getByText('26/10 – 01/11/2026', { exact: true })).toBeVisible();
  await expect(timetable.getByText('Tuần này chưa có buổi học.', { exact: true })).toBeVisible();
  await timetable.getByRole('button', { name: 'Tuần này', exact: true }).click();
  await expect(page).not.toHaveURL(/tuan=/);
  await expect(timetable.getByText('19/10 – 25/10/2026', { exact: true })).toBeVisible();

  // Responsive checks at 768, 390, 320 including strict 44x44px touch targets at 320px
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        { message: `schedule overflow at ${width}px` },
      )
      .toBe(true);
    const sub44 = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => ({
          label: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30),
          w: Math.round(el.getBoundingClientRect().width),
          h: Math.round(el.getBoundingClientRect().height),
        })),
    );
    expect(sub44, `sub-44px controls at ${width}px`).toEqual([]);
  }
  await page.screenshot({ path: resolve(folder, 'student-schedule-320.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    )
    .toBe(true);
  // Mobile view preserves notes indicator on completed lesson
  await expect(timetable.getByText('Đã có ghi chú buổi học')).toBeAttached();
  await page.screenshot({ path: resolve(folder, 'student-schedule-390.png'), fullPage: true });

  // Tap an empty day (Monday 19/10) on mobile week strip, then reset to whole week
  const dayGroup = timetable.getByRole('group', { name: 'Chọn ngày trong tuần', exact: true });
  await dayGroup.getByRole('button').first().click();
  await expect(timetable.getByText('Ngày 19/10 chưa có buổi học.', { exact: true })).toBeVisible();
  await timetable.getByRole('button', { name: 'Xem cả tuần', exact: true }).first().click();
  await expect(timetable.getByText('09:00–10:00', { exact: true })).toBeVisible();
});

test('LearnerScheduleTimetable handles high-density early slots, error footer gating, and multi-enrollment awaiting_plan switch', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));
  const secondEnrollmentId = '00000000-0000-4000-8000-000000000199';
  const secondEnrollment = {
    ...sampleEnrollment,
    id: secondEnrollmentId,
    course_title_snapshot: 'Giao tiếp đánh giá đầu vào 1–1',
    onboarding_policy_snapshot: 'diagnostic_required',
    onboarding_status: 'awaiting_plan',
  };

  let failLessons = true;
  const denseLessons = [
    {
      ...sampleLesson,
      id: '00000000-0000-4000-8000-000000000901',
      starts_at: '2026-10-19T21:00:00Z', // Tue 04:00-05:00 GMT+7 (early)
      ends_at: '2026-10-19T22:00:00Z',
      status: 'scheduled',
      lesson_kind: 'diagnostic',
      reschedule_count: 0,
      series_id: null,
      has_notes: false,
      has_feedback: false,
    },
    {
      ...sampleLesson,
      id: '00000000-0000-4000-8000-000000000902',
      starts_at: '2026-10-20T12:00:00Z', // Tue 19:00-20:00 GMT+7
      ends_at: '2026-10-20T13:00:00Z',
      status: 'completed',
      lesson_kind: 'regular',
      reschedule_count: 0,
      series_id: '00000000-0000-4000-8000-000000000555',
      has_notes: true,
      has_feedback: true,
    },
    {
      ...sampleLesson,
      id: '00000000-0000-4000-8000-000000000903',
      starts_at: '2026-10-20T12:00:00Z', // Tue 19:00-20:00 same slot cancelled
      ends_at: '2026-10-20T13:00:00Z',
      status: 'cancelled',
      lesson_kind: 'regular',
      reschedule_count: 1,
      series_id: null,
      has_notes: false,
      has_feedback: false,
    },
    {
      ...sampleLesson,
      id: '00000000-0000-4000-8000-000000000904',
      starts_at: '2026-10-20T13:30:00Z', // Tue 20:30-21:30 stacked 3rd lesson
      ends_at: '2026-10-20T14:30:00Z',
      status: 'no_show',
      lesson_kind: 'regular',
      reschedule_count: 0,
      series_id: null,
      has_notes: false,
      has_feedback: false,
    },
    {
      ...sampleLesson,
      id: '00000000-0000-4000-8000-000000000905',
      enrollment_id: secondEnrollmentId,
      starts_at: '2026-10-23T07:00:00Z', // Fri 14:00-15:00 GMT+7 (afternoon)
      ends_at: '2026-10-23T08:00:00Z',
      status: 'completed',
      lesson_kind: 'diagnostic',
      reschedule_count: 0,
      series_id: null,
      has_notes: true,
      has_feedback: false,
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({
        json: { items: [sampleEnrollment, secondEnrollment], next_cursor: null },
      });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/enrollments/' + secondEnrollmentId)
      return route.fulfill({ json: secondEnrollment });
    if (path === '/teachers')
      return route.fulfill({ json: { items: [users.teacher], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId + '/credit-ledger') {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 0, reserved: 1, consumed: 3 } },
      });
    }
    if (path === '/lessons') {
      if (failLessons) {
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      }
      return route.fulfill({ json: { items: denseLessons, next_cursor: null } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/lich-hoc?ho-so=${enrollmentId}`);
  const timetable = page.getByRole('region', { name: 'Thời khóa biểu tuần', exact: true });
  await expect(timetable.getByRole('alert')).toBeVisible();
  // Error state MUST NOT display misleading (0) counts in the footer
  await expect(timetable.getByText('Đã đặt (0)', { exact: true })).toHaveCount(0);
  await expect(timetable.getByText('Đã hoàn thành (0)', { exact: true })).toHaveCount(0);
  // 0 available + 1 reserved hides Đặt buổi học and shows reserved-credits link to /student/hoc-phi
  await expect(page.getByRole('link', { name: 'Đặt buổi học', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: '1 buổi đang giữ chỗ', exact: true }),
  ).toHaveAttribute('href', `/student/hoc-phi?ho-so=${enrollmentId}`);

  // Recover from error and verify high-density early row + stacked 3-lesson cell + studyMinutes
  failLessons = false;
  await timetable.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(timetable.getByRole('rowheader', { name: /Sớm/ })).toBeVisible();
  // 3 active lessons (1 scheduled + 1 completed + 1 no_show; 1 cancelled excluded per M-P3-02), 2 hours active study time
  await expect(timetable.getByText('3 buổi · 2 giờ', { exact: true })).toBeVisible();
  await expect(timetable.getByText('Vắng mặt (1)', { exact: true })).toBeVisible();
  await expect(timetable.getByText('Đã hủy (1)', { exact: true })).toBeVisible();
  await expect(timetable.locator('.pill').filter({ hasText: 'Đánh giá đầu vào' })).toBeVisible();
  await expect(timetable.locator('.pill').filter({ hasText: 'Lịch hàng tuần' })).toBeVisible();

  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    const badgeIssues = await timetable.evaluate((root) => {
      let issues = 0;
      for (const link of root.querySelectorAll('a')) {
        const linkRect = link.getBoundingClientRect();
        for (const badge of link.querySelectorAll('[data-slot="badge"]')) {
          const rect = badge.getBoundingClientRect();
          if (rect.right > linkRect.right + 1) issues += 1;
          if (badge.scrollWidth > badge.clientWidth + 1) issues += 1;
        }
      }
      return issues;
    });
    expect(badgeIssues, `dense badge clipping/truncation at ${width}px`).toBe(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({
    path: resolve(folder, 'student-schedule-dense-1440.png'),
    fullPage: true,
  });

  // Switch to 2nd enrollment (awaiting_plan) via enrollment selector and confirm clean state swap
  await page.getByLabel('Hồ sơ học', { exact: true }).selectOption(secondEnrollmentId);
  await expect(page).toHaveURL(new RegExp(`ho-so=${secondEnrollmentId}`));
  await expect(page.getByText('Chờ công bố lộ trình', { exact: true })).toBeVisible();
  await expect(timetable.getByText('1 buổi · 1 giờ', { exact: true })).toBeVisible();
  await expect(timetable.getByText('14:00–15:00', { exact: true })).toBeVisible();
  await expect(timetable.getByRole('rowheader', { name: /Sớm/ })).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('LearnerRoadmap renders bento progress, skill targets, timeline, version switch, evidence modal and 5 viewports', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));
  const plan2Id = '00000000-0000-4000-8000-000000000301';
  const plan1Id = '00000000-0000-4000-8000-000000000300';
  const item1Id = '00000000-0000-4000-8000-000000000302';
  const item2Id = '00000000-0000-4000-8000-000000000303';
  const oldItemId = '00000000-0000-4000-8000-000000000304';

  const plan2 = {
    id: plan2Id,
    enrollment_id: enrollmentId,
    revision: 2,
    status: 'published',
    goal: 'Đạt IELTS Speaking 7.0 và Writing Task 2 mạch lạc',
    version: 2,
    created_at: '2026-10-01T08:00:00Z',
    published_at: '2026-10-05T08:00:00Z',
    retired_at: null,
    items: [
      {
        id: item1Id,
        sequence_no: 1,
        skill: 'speaking',
        objective: 'Mở rộng ý Part 3 với lập luận hai chiều và ví dụ thực tế',
        target_score: 75,
        target_date: '2026-11-15',
      },
      {
        id: item2Id,
        sequence_no: 2,
        skill: 'writing',
        objective: 'Hoàn thiện cấu trúc bài luận Opinion & Discussion đạt 75/100',
        target_score: 75,
        target_date: '2026-11-30',
      },
    ],
  };

  const plan1 = {
    id: plan1Id,
    enrollment_id: enrollmentId,
    revision: 1,
    status: 'retired',
    goal: 'Xây nền tảng phản xạ nói và câu phức học thuật',
    version: 3,
    created_at: '2026-09-01T08:00:00Z',
    published_at: '2026-09-05T08:00:00Z',
    retired_at: '2026-10-05T08:00:00Z',
    items: [
      {
        id: oldItemId,
        sequence_no: 1,
        skill: 'speaking',
        objective: 'Trả lời trôi chảy Part 1 không ngắt quãng quá 2 giây',
        target_score: 70,
        target_date: '2026-10-01',
      },
    ],
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/assessments')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000402',
              enrollment_id: enrollmentId,
              assessed_at: '2026-10-18T10:00:00Z',
              created_at: '2026-10-18T10:00:00Z',
              published_at: '2026-10-18T12:00:00Z',
              status: 'published',
              supersedes_id: null,
              rubric_version: 'internal-v1',
              comment: 'Tiến bộ rõ.',
              version: 1,
              scores: [
                { skill: 'listening', score: 75, rationale: 'Nghe tốt.' },
                { skill: 'speaking', score: 72, rationale: 'Mở rộng ý Part 3.' },
                { skill: 'reading', score: 78, rationale: 'Đọc nhanh.' },
                { skill: 'writing', score: 71, rationale: 'Lập luận rõ.' },
              ],
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/learning-plans') {
      const status = url.searchParams.get('status');
      const items =
        status === 'retired' ? [plan1] : status === 'published' ? [plan2] : [plan2, plan1];
      return route.fulfill({ json: { items, next_cursor: null } });
    }
    if (path === `/learning-plans/${plan2Id}/stage-progress`)
      return route.fulfill({
        json: {
          plan_id: plan2Id,
          as_of_date: '2026-10-24',
          prior_completed_count: 1,
          suggested_mode: null,
          recommendation: 'continue_plan',
          summary: {
            total: 2,
            completed: 0,
            in_progress: 1,
            not_started: 1,
            overdue: 0,
            completion_percent: 0,
          },
          items: [
            {
              item_id: item1Id,
              sequence_no: 1,
              skill: 'speaking',
              objective: 'Mở rộng ý Part 3 với lập luận hai chiều và ví dụ thực tế',
              status: 'in_progress',
              reason: 'Đã mở rộng được luận điểm 2 chiều, cần thêm ví dụ thực tế.',
              updated_at: '2026-10-22T14:30:00Z',
              version: 1,
              target_date: '2026-11-15',
              overdue: false,
              qualifying_evidence_count: 1,
              goal_requirement: null,
            },
            {
              item_id: item2Id,
              sequence_no: 2,
              skill: 'writing',
              objective: 'Hoàn thiện cấu trúc bài luận Opinion & Discussion đạt 75/100',
              status: 'not_started',
              reason: '',
              updated_at: null,
              version: 1,
              target_date: '2026-11-30',
              overdue: false,
              qualifying_evidence_count: 0,
              goal_requirement: null,
            },
          ],
        },
      });
    if (path === `/learning-plans/${plan1Id}/stage-progress`)
      return route.fulfill({
        json: {
          plan_id: plan1Id,
          as_of_date: '2026-10-24',
          prior_completed_count: 0,
          suggested_mode: null,
          recommendation: 'continue_plan',
          summary: {
            total: 1,
            completed: 1,
            in_progress: 0,
            not_started: 0,
            overdue: 0,
            completion_percent: 100,
          },
          items: [
            {
              item_id: oldItemId,
              sequence_no: 1,
              skill: 'speaking',
              objective: 'Trả lời trôi chảy Part 1 không ngắt quãng quá 2 giây',
              status: 'completed',
              reason: 'Đạt mốc phản xạ Part 1.',
              updated_at: '2026-10-04T11:00:00Z',
              version: 2,
              target_date: '2026-10-01',
              overdue: false,
              qualifying_evidence_count: 1,
              goal_requirement: null,
            },
          ],
        },
      });
    if (path === `/learning-plan-items/${item1Id}/evidence`)
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000991',
              attainment: 'with_support',
              comment: 'Học viên trả lời mạch lạc sau một câu hỏi gợi mở.',
              recorded_by_name: 'Trần Thu Lan',
              created_at: '2026-10-20T13:00:00Z',
              source_kind: 'lesson',
              source_id: lessonId,
              source_score: 72,
              source_excerpt: 'Buổi học Tiếng Anh 1-1 · Phần luyện Part 3.',
              submission_attempt_no: null,
            },
          ],
          source_options: [],
          lineage: [],
          lineage_truncated: false,
          next_cursor: null,
        },
      });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/lo-trinh?ho-so=${enrollmentId}`);

  const roadmapCard = page.getByRole('region', { name: 'Nội dung lộ trình', exact: true });
  const progressRegion = roadmapCard.getByRole('region', { name: 'Tiến độ lộ trình', exact: true });
  await expect(roadmapCard.getByRole('heading', { name: plan2.goal, exact: true })).toBeVisible();
  await expect(
    progressRegion.getByRole('progressbar', { name: 'Tỷ lệ hoàn thành mục tiêu', exact: true }),
  ).toHaveAttribute('aria-valuenow', '0');
  await expect(progressRegion.getByText('72 → 75/100', { exact: true })).toBeVisible();
  await expect(progressRegion.getByText('71 → 75/100', { exact: true })).toBeVisible();
  await expect(
    progressRegion.getByText('Đã hoàn thành trước đó: 1 mục tiêu ở các phiên bản trước.', {
      exact: true,
    }),
  ).toBeVisible();

  // Reload button restores keyboard focus cleanly
  const reloadBtn = roadmapCard.getByRole('button', { name: 'Tải lại tiến độ', exact: true });
  await reloadBtn.click();
  await expect(reloadBtn).toBeFocused();

  // Evidence modal opens from milestone action button and closes on Escape
  await roadmapCard
    .getByRole('button', { name: /^Xem bằng chứng/ })
    .first()
    .click();
  const evidenceDialog = page.getByRole('dialog', { name: 'Bằng chứng học tập', exact: true });
  await expect(
    evidenceDialog.getByText('Học viên trả lời mạch lạc sau một câu hỏi gợi mở.', { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(evidenceDialog).toHaveCount(0);

  // Switch to retired plan, verify .pill & version copy & hidden Tự luyện AI links, then jump back
  await roadmapCard.getByLabel('Phiên bản lộ trình', { exact: true }).selectOption(plan1Id);
  await expect(roadmapCard.locator('.pill').filter({ hasText: 'Phiên bản trước' })).toBeVisible();
  await expect(roadmapCard.getByText('Phiên bản 1', { exact: true })).toBeVisible();
  await expect(roadmapCard.getByText('Đang xem phiên bản lưu trữ.', { exact: true })).toBeVisible();
  await expect(roadmapCard.getByRole('link', { name: /^Tự luyện AI · / })).toHaveCount(0);
  await roadmapCard.getByRole('button', { name: 'Xem bản đang áp dụng', exact: true }).click();
  await expect(roadmapCard.getByRole('heading', { name: plan2.goal, exact: true })).toBeVisible();

  // WCAG contrast checks across heading, reload button, and spotlight CTA
  expect(await contrastRatio(page.getByRole('heading', { level: 1 }))).toBeGreaterThanOrEqual(4.5);
  expect(await contrastRatio(reloadBtn)).toBeGreaterThanOrEqual(4.5);
  expect(
    await contrastRatio(roadmapCard.getByRole('link', { name: /^Tự luyện AI · / }).first()),
  ).toBeGreaterThanOrEqual(4.5);

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const vw = await page.evaluate(() => document.documentElement.clientWidth);
        return page.evaluate((w) => document.documentElement.scrollWidth <= w, vw);
      })
      .toBe(true)
      .catch(async (err) => {
        const culprits = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          return Array.from(document.querySelectorAll('body *'))
            .filter((el) => el.getBoundingClientRect().right > vw + 1)
            .slice(0, 10)
            .map((el) => ({
              tag: el.tagName,
              cls: String(el.className || '').slice(0, 80),
              txt: (el.textContent || '').trim().slice(0, 40),
              right: Math.round(el.getBoundingClientRect().right),
              sw: document.documentElement.scrollWidth,
              vw,
            }));
        });
        throw new Error(`Overflow at ${width}px: ${JSON.stringify(culprits)} — ${String(err)}`);
      });
    const sub44 = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => ({
          label: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30),
          w: Math.round(el.getBoundingClientRect().width),
          h: Math.round(el.getBoundingClientRect().height),
        })),
    );
    expect(sub44, `sub-44px controls on roadmap at ${width}px`).toEqual([]);
    if (width !== 768) {
      await page.screenshot({
        path: resolve(folder, `student-roadmap-${width}.png`),
        fullPage: true,
      });
    }
  }
});

test('LearnerRoadmap handles 4-milestone dense timeline, filters, undated goal, error retry and empty state', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));
  const planId = '00000000-0000-4000-8000-000000000350';
  let hasPlan = true;
  let failProgress = true;

  const densePlan = {
    id: planId,
    enrollment_id: enrollmentId,
    revision: 3,
    status: 'published',
    goal: 'Bứt tốc 4 kỹ năng IELTS lên 7.5 trong 8 tuần',
    version: 1,
    created_at: '2026-10-01T08:00:00Z',
    published_at: '2026-10-05T08:00:00Z',
    retired_at: null,
    items: [
      {
        id: '00000000-0000-4000-8000-000000000351',
        sequence_no: 1,
        skill: 'listening',
        objective: 'Nghe chép chính xác số liệu Section 1 & Section 2',
        target_score: 80,
        target_date: '2026-10-15',
      },
      {
        id: '00000000-0000-4000-8000-000000000352',
        sequence_no: 2,
        skill: 'speaking',
        objective: 'Trình bày quan điểm Part 3 với 2 luận điểm đối chiếu',
        target_score: 75,
        target_date: '2026-10-21',
      },
      {
        id: '00000000-0000-4000-8000-000000000353',
        sequence_no: 3,
        skill: 'reading',
        objective: 'Xử lý dạng True/False/Not Given dưới 18 phút',
        target_score: 80,
        target_date: '2026-10-29',
        goal_requirement: { min_evidence_count: 2, required_attainment: 'independent' },
      },
      {
        id: '00000000-0000-4000-8000-000000000354',
        sequence_no: 4,
        skill: 'writing',
        objective: 'Hoàn thiện bài luận Task 2 không lỗi liên kết đoạn',
        target_score: 0,
        target_date: null,
      },
    ],
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/assessments')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000402',
              enrollment_id: enrollmentId,
              assessed_at: '2026-10-18T10:00:00Z',
              created_at: '2026-10-18T10:00:00Z',
              published_at: '2026-10-18T12:00:00Z',
              status: 'published',
              supersedes_id: null,
              rubric_version: 'internal-v1',
              comment: 'Nhận xét.',
              version: 1,
              scores: [
                { skill: 'listening', score: 75, rationale: '' },
                { skill: 'speaking', score: 72, rationale: '' },
                { skill: 'reading', score: 78, rationale: '' },
                { skill: 'writing', score: 71, rationale: '' },
              ],
            },
          ],
          next_cursor: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/learning-plans') {
      const status = url.searchParams.get('status');
      const items = hasPlan && status !== 'retired' ? [densePlan] : [];
      return route.fulfill({ json: { items, next_cursor: null } });
    }
    if (path === `/learning-plans/${planId}/stage-progress`) {
      if (failProgress) {
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      }
      return route.fulfill({
        json: {
          plan_id: planId,
          as_of_date: '2026-10-24',
          prior_completed_count: 1,
          suggested_mode: 'pace_delay',
          recommendation: 'review_pace',
          summary: {
            total: 4,
            completed: 1,
            in_progress: 2,
            not_started: 1,
            overdue: 1,
            completion_percent: 25,
          },
          items: [
            {
              item_id: '00000000-0000-4000-8000-000000000351',
              sequence_no: 1,
              skill: 'listening',
              objective: 'Nghe chép chính xác số liệu Section 1 & Section 2',
              status: 'completed',
              reason: 'Đạt 36/40 câu đúng trong bài luyện.',
              updated_at: '2026-10-14T15:00:00Z',
              version: 2,
              target_date: '2026-10-15',
              overdue: false,
              qualifying_evidence_count: 1,
              goal_requirement: null,
            },
            {
              item_id: '00000000-0000-4000-8000-000000000352',
              sequence_no: 2,
              skill: 'speaking',
              objective: 'Trình bày quan điểm Part 3 với 2 luận điểm đối chiếu',
              status: 'in_progress',
              reason: 'Cần bổ sung dẫn chứng số liệu khi trả lời.',
              updated_at: '2026-10-20T12:00:00Z',
              version: 1,
              target_date: '2026-10-21',
              overdue: true,
              qualifying_evidence_count: 1,
              goal_requirement: null,
            },
            {
              item_id: '00000000-0000-4000-8000-000000000353',
              sequence_no: 3,
              skill: 'reading',
              objective: 'Xử lý dạng True/False/Not Given dưới 18 phút',
              status: 'in_progress',
              reason: '',
              updated_at: null,
              version: 1,
              target_date: '2026-10-29',
              overdue: false,
              qualifying_evidence_count: 1,
              goal_requirement: { min_evidence_count: 2, required_attainment: 'independent' },
            },
            {
              item_id: '00000000-0000-4000-8000-000000000354',
              sequence_no: 4,
              skill: 'writing',
              objective: 'Hoàn thiện bài luận Task 2 không lỗi liên kết đoạn',
              status: 'not_started',
              reason: '',
              updated_at: null,
              version: 1,
              target_date: null,
              overdue: false,
              qualifying_evidence_count: 0,
              goal_requirement: null,
            },
          ],
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/lo-trinh?ho-so=${enrollmentId}`);
  const roadmapCard = page.getByRole('region', { name: 'Nội dung lộ trình', exact: true });
  await expect(roadmapCard.getByRole('alert')).toBeVisible();

  // Retry stage-progress error and verify dense 4-milestone state
  failProgress = false;
  await roadmapCard.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(roadmapCard.getByText('4 bước', { exact: true })).toBeVisible();
  await expect(roadmapCard.getByText('Trễ 3 ngày', { exact: true })).toBeVisible();
  await expect(roadmapCard.getByText('Còn 5 ngày', { exact: true })).toBeVisible();
  await expect(roadmapCard.getByText('Chưa đặt ngày dự kiến', { exact: true })).toBeVisible();
  await expect(roadmapCard.getByText('Điểm mục tiêu 0/100', { exact: true })).toBeVisible();
  await expect(roadmapCard.getByText('Cần thêm 1 bằng chứng', { exact: true })).toBeVisible();

  await page.screenshot({
    path: resolve(folder, 'student-roadmap-dense-1440.png'),
    fullPage: true,
  });

  // Verify milestone filter ToggleGroup
  await roadmapCard.getByRole('radio', { name: 'Quá hạn', exact: true }).click();
  await expect(roadmapCard.locator('ol.plan-list > li')).toHaveCount(1);
  await roadmapCard.getByRole('radio', { name: 'Hoàn thành', exact: true }).click();
  await expect(roadmapCard.locator('ol.plan-list > li')).toHaveCount(1);
  await roadmapCard.getByRole('radio', { name: 'Tất cả', exact: true }).click();
  await expect(roadmapCard.locator('ol.plan-list > li')).toHaveCount(4);

  // Verify empty state when no published/retired plan exists
  hasPlan = false;
  await page.reload();
  await expect(
    page.getByText('Giáo viên chưa công bố lộ trình của bạn.', { exact: true }),
  ).toBeVisible();
});

test('OnboardingBlueprint guides awaiting_diagnostic/awaiting_plan and JourneyPathMap selects milestones', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));
  const planId = '00000000-0000-4000-8000-000000000370';
  let onboardingStatus: 'awaiting_diagnostic' | 'awaiting_plan' | 'ready' = 'awaiting_diagnostic';
  let availableCredits = 4;
  let hasPlan = false;

  const diagnosticAssessment = {
    id: '00000000-0000-4000-8000-000000000470',
    enrollment_id: enrollmentId,
    assessed_at: '2026-10-02T09:00:00Z',
    created_at: '2026-10-02T09:00:00Z',
    published_at: '2026-10-02T11:00:00Z',
    status: 'published',
    supersedes_id: null,
    rubric_version: 'internal-v1',
    comment: 'Đánh giá đầu vào.',
    version: 1,
    scores: [
      { skill: 'listening', score: 62, rationale: '' },
      { skill: 'speaking', score: 58, rationale: '' },
      { skill: 'reading', score: 68, rationale: '' },
      { skill: 'writing', score: 60, rationale: '' },
    ],
  };

  const journeyPlan = {
    id: planId,
    enrollment_id: enrollmentId,
    source_assessment_id: diagnosticAssessment.id,
    revision: 1,
    status: 'published',
    goal: 'Lộ trình IELTS 4 kỹ năng từ đầu vào lên 75/100',
    version: 1,
    created_at: '2026-10-03T08:00:00Z',
    published_at: '2026-10-04T08:00:00Z',
    retired_at: null,
    items: [
      {
        id: '00000000-0000-4000-8000-000000000371',
        sequence_no: 1,
        skill: 'listening',
        objective: 'Nắm từ khóa và số liệu trong hội thoại học thuật',
        target_score: 75,
        target_date: '2026-10-20',
      },
      {
        id: '00000000-0000-4000-8000-000000000372',
        sequence_no: 2,
        skill: 'speaking',
        objective: 'Phản xạ Part 2 theo cấu trúc 3 phần mạch lạc',
        target_score: 74,
        target_date: '2026-11-12',
        goal_requirement: { min_evidence_count: 2, required_attainment: 'guided' },
      },
    ],
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const currentEnrollment = {
      ...sampleEnrollment,
      onboarding_policy_snapshot: 'diagnostic_required',
      onboarding_status: onboardingStatus,
    };

    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [currentEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: currentEnrollment });
    if (path === '/lessons')
      return route.fulfill({ json: { items: [sampleLesson], next_cursor: null } });
    if (path === '/assignments') return route.fulfill({ json: { items: [], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId + '/credit-ledger')
      return route.fulfill({
        json: {
          totals: {
            available: availableCredits,
            reserved: 0,
            spent: 0,
          },
          items: [],
          next_cursor: null,
        },
      });
    if (path === '/assessments')
      return route.fulfill({
        json: {
          items: onboardingStatus === 'awaiting_diagnostic' ? [] : [diagnosticAssessment],
          next_cursor: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/learning-plans')
      return route.fulfill({ json: { items: hasPlan ? [journeyPlan] : [], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId + '/reassessment-checkpoints')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000970',
              enrollment_id: enrollmentId,
              rubric_version: 'internal-v1',
              status: 'scheduled',
              trigger_kind: 'date',
              due_date: '2026-11-30',
            },
          ],
        },
      });
    if (path === `/learning-plans/${planId}/stage-progress`)
      return route.fulfill({
        json: {
          plan_id: planId,
          as_of_date: '2026-10-24',
          prior_completed_count: 0,
          suggested_mode: null,
          recommendation: 'continue_plan',
          summary: {
            total: 2,
            completed: 1,
            in_progress: 1,
            not_started: 0,
            overdue: 0,
            completion_percent: 50,
          },
          items: [
            {
              item_id: '00000000-0000-4000-8000-000000000371',
              sequence_no: 1,
              skill: 'listening',
              objective: 'Nắm từ khóa và số liệu trong hội thoại học thuật',
              status: 'completed',
              reason: 'Hoàn tất tốt.',
              updated_at: '2026-10-18T09:00:00Z',
              version: 1,
              target_date: '2026-10-20',
              overdue: false,
              qualifying_evidence_count: 1,
              goal_requirement: null,
            },
            {
              item_id: '00000000-0000-4000-8000-000000000372',
              sequence_no: 2,
              skill: 'speaking',
              objective: 'Phản xạ Part 2 theo cấu trúc 3 phần mạch lạc',
              status: 'in_progress',
              reason: '',
              updated_at: null,
              version: 1,
              target_date: '2026-11-12',
              overdue: false,
              qualifying_evidence_count: 1,
              goal_requirement: { min_evidence_count: 2, required_attainment: 'guided' },
            },
          ],
        },
      });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  // 1. Today screen shows shortcut to Onboarding Blueprint when awaiting diagnostic
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student?ho-so=${enrollmentId}`);
  const previewLink = page.getByRole('link', { name: 'Xem khung lộ trình', exact: true });
  await expect(previewLink).toBeVisible();
  await previewLink.click();
  await expect(page).toHaveURL(new RegExp(`/student/lo-trinh`));

  // 2. OnboardingBlueprint awaiting_diagnostic with available credits
  await expect(page.getByText('Khung lộ trình học', { exact: true })).toBeVisible();
  await expect(page.getByText('Bước 1: Đánh giá đầu vào', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Đặt buổi đánh giá đầu vào/ })).toBeVisible();
  await page.screenshot({
    path: resolve(folder, 'student-roadmap-onboarding-1440.png'),
    fullPage: true,
  });

  // 3. Zero credits switches CTA to Xem học phí
  availableCredits = 0;
  await page.reload();
  await expect(page.getByText('Hết buổi đặt lịch', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Xem học phí/ })).toBeVisible();

  // 4. awaiting_plan advances step indicator to step 2
  onboardingStatus = 'awaiting_plan';
  await page.reload();
  await expect(page.getByText('Bước 2: Chờ lộ trình', { exact: true })).toBeVisible();
  await expect(page.getByText('Chờ giáo viên công bố', { exact: true })).toBeVisible();

  // 5. Published plan renders JourneyPathMap with Baseline, interactive milestones, and Reassessment
  onboardingStatus = 'ready';
  hasPlan = true;
  await page.reload();
  const journeyMap = page.getByRole('region', { name: 'Bản đồ hành trình lộ trình', exact: true });
  await expect(journeyMap).toBeVisible();
  await expect(journeyMap.getByRole('link', { name: /Đầu vào/ })).toBeVisible();
  await expect(journeyMap.getByRole('link', { name: /Tái đánh giá/ })).toBeVisible();

  const step2Node = journeyMap.getByRole('button', {
    name: /Chặng 2 · Nói · Phản xạ Part 2/,
  });
  await expect(step2Node).toHaveAttribute('aria-pressed', 'false');
  await step2Node.click();
  await expect(step2Node).toHaveAttribute('aria-pressed', 'true');
  await expect(
    journeyMap.getByRole('button', { name: 'Bỏ chọn chặng', exact: true }),
  ).toBeVisible();

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const vw = await page.evaluate(() => document.documentElement.clientWidth);
        return page.evaluate((w) => document.documentElement.scrollWidth <= w, vw);
      })
      .toBe(true)
      .catch(async (err) => {
        const culprits = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          return Array.from(document.querySelectorAll('body *'))
            .filter((el) => el.getBoundingClientRect().right > vw + 1)
            .slice(0, 10)
            .map((el) => ({
              tag: el.tagName,
              cls: String(el.className || '').slice(0, 80),
              txt: (el.textContent || '').trim().slice(0, 40),
              right: Math.round(el.getBoundingClientRect().right),
              sw: document.documentElement.scrollWidth,
              vw,
            }));
        });
        throw new Error(`Overflow at ${width}px: ${JSON.stringify(culprits)} — ${String(err)}`);
      });
    const sub44 = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)),
    );
    expect(sub44, `sub-44px controls on journey map at ${width}px`).toEqual([]);
  }
});

test('LearnerCompetencyView renders Radar, CEFR gauge, analytic rubric bars, IELTS scale, and WCAG compliance', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));
  const planId = '00000000-0000-4000-8000-000000000380';
  let useIelts = false;

  const internalBaseline = {
    id: '00000000-0000-4000-8000-000000000481',
    enrollment_id: enrollmentId,
    assessed_at: '2026-09-15T09:00:00Z',
    created_at: '2026-09-15T09:00:00Z',
    published_at: '2026-09-15T11:00:00Z',
    status: 'published',
    supersedes_id: null,
    rubric_version: 'internal-v1',
    overall_score: 64,
    cefr_level: 'B1',
    comment: 'Đầu vào ổn định.',
    version: 1,
    scores: [
      { skill: 'listening', score: 62, rationale: '' },
      { skill: 'speaking', score: 60, rationale: '' },
      { skill: 'reading', score: 68, rationale: '' },
      { skill: 'writing', score: 66, rationale: '' },
    ],
  };

  const internalLatest = {
    id: '00000000-0000-4000-8000-000000000482',
    enrollment_id: enrollmentId,
    assessed_at: '2026-10-20T09:00:00Z',
    created_at: '2026-10-20T09:00:00Z',
    published_at: '2026-10-20T12:00:00Z',
    status: 'published',
    supersedes_id: null,
    rubric_version: 'internal-v1',
    overall_score: 76,
    cefr_level: 'B2',
    comment: 'Bứt phá tốt ở Nghe và Nói.',
    version: 1,
    scores: [
      { skill: 'listening', score: 78, rationale: 'Nghe tốt ý chính và chi tiết.' },
      { skill: 'speaking', score: 74, rationale: 'Trả lời trôi chảy, phát âm tự nhiên.' },
      { skill: 'reading', score: 80, rationale: 'Xử lý đoạn đọc học thuật nhanh.' },
      { skill: 'writing', score: 72, rationale: 'Liên kết đoạn rõ, ít lỗi ngữ pháp.' },
    ],
    criterion_scores: [
      {
        skill: 'speaking',
        task_code: 'speaking_part2',
        criterion_id: 'fluency',
        title: 'Độ trôi chảy & mạch lạc',
        score: 76,
        rationale: 'Diễn đạt mượt, ít ngập ngừng.',
      },
      {
        skill: 'writing',
        task_code: 'writing_task2',
        criterion_id: 'task_response',
        title: 'Trả lời đúng trọng tâm',
        score: 74,
        rationale: '',
      },
    ],
  };

  const ieltsRubric = {
    version: 'ielts-academic-v1',
    program: 'ielts_academic',
    title: 'IELTS Academic',
    scale_min: 0,
    scale_max: 9,
    step: 0.5,
    unit_label: 'band',
    aggregation_rule: 'mean_half_band',
    review_status: 'approved',
  };

  const ieltsAssessment = {
    id: '00000000-0000-4000-8000-000000000483',
    enrollment_id: enrollmentId,
    assessed_at: '2026-10-22T09:00:00Z',
    created_at: '2026-10-22T09:00:00Z',
    published_at: '2026-10-22T12:00:00Z',
    status: 'published',
    supersedes_id: null,
    rubric_version: 'ielts-academic-v1',
    rubric: ieltsRubric,
    overall_score: 7.0,
    cefr_level: 'C1',
    comment: 'Band IELTS ổn định ở mức 7.0.',
    version: 1,
    scores: [
      { skill: 'listening', score: 7.5, rationale: '' },
      { skill: 'speaking', score: 6.5, rationale: '' },
      { skill: 'reading', score: 7.5, rationale: '' },
      { skill: 'writing', score: 6.5, rationale: '' },
    ],
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/rubrics')
      return route.fulfill({ json: { items: [{ ...ieltsRubric, active: true, criteria: [] }] } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/assessments')
      return route.fulfill({
        json: {
          items: useIelts ? [ieltsAssessment] : [internalLatest, internalBaseline],
          next_cursor: null,
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/learning-plans')
      return route.fulfill({
        json: {
          items: [
            {
              id: planId,
              enrollment_id: enrollmentId,
              source_assessment_id: internalBaseline.id,
              revision: 1,
              status: 'published',
              goal: 'Đạt 80 điểm tổng thể',
              version: 1,
              created_at: '2026-09-16T08:00:00Z',
              published_at: '2026-09-17T08:00:00Z',
              retired_at: null,
              items: [
                {
                  id: '00000000-0000-4000-8000-000000000381',
                  sequence_no: 1,
                  skill: 'speaking',
                  objective: 'Mở rộng Part 3',
                  target_score: 82,
                  target_date: '2026-11-20',
                },
              ],
            },
          ],
          next_cursor: null,
        },
      });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/nang-luc?ho-so=${enrollmentId}`);

  const card = page.locator('.assessment-result');
  await expect(card).toBeVisible();
  await expect(card.locator('[data-slot="chart"] svg.recharts-surface')).toHaveCount(1);
  await expect(card.getByRole('list', { name: '7 bậc CEFR', exact: true })).toBeVisible();
  await expect(card.getByText('B2', { exact: true }).first()).toBeVisible();
  await expect(card.getByText('Độ trôi chảy & mạch lạc', { exact: true })).toBeVisible();
  await expect(card.locator('.assessment-point')).toHaveCount(4);
  await expect(card.locator('.assessment-point').first()).toHaveText('78/100');

  const toggleBaseline = card.getByRole('button', { name: 'Đầu vào', exact: true });
  const toggleTarget = card.getByRole('button', { name: 'Đích', exact: true });
  await expect(toggleBaseline).toHaveAttribute('aria-pressed', 'true');
  await toggleBaseline.click();
  await expect(toggleBaseline).toHaveAttribute('aria-pressed', 'false');
  await toggleBaseline.click();
  await expect(toggleTarget).toHaveAttribute('aria-pressed', 'true');

  expect(
    await contrastRatio(page.locator('.learning-links a[aria-current="page"]')),
  ).toBeGreaterThanOrEqual(4.5);
  expect(await contrastRatio(toggleBaseline)).toBeGreaterThanOrEqual(4.5);

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const vw = await page.evaluate(() => document.documentElement.clientWidth);
        return page.evaluate((w) => document.documentElement.scrollWidth <= w, vw);
      })
      .toBe(true)
      .catch(async (err) => {
        const culprits = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          return Array.from(document.querySelectorAll('body *'))
            .filter((el) => el.getBoundingClientRect().right > vw + 1)
            .slice(0, 10)
            .map((el) => ({
              tag: el.tagName,
              cls: String(el.className || '').slice(0, 80),
              txt: (el.textContent || '').trim().slice(0, 40),
              right: Math.round(el.getBoundingClientRect().right),
              sw: document.documentElement.scrollWidth,
              vw,
            }));
        });
        throw new Error(`Overflow at ${width}px: ${JSON.stringify(culprits)} — ${String(err)}`);
      });
    const sub44 = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)),
    );
    expect(sub44, `sub-44px controls on competency at ${width}px`).toEqual([]);
    if (width !== 768) {
      await page.screenshot({
        path: resolve(folder, `student-competency-${width}.png`),
        fullPage: true,
      });
    }
  }

  // Verify IELTS 0-9 scale renders without /100 anywhere in the assessment card
  useIelts = true;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await expect(card.locator('.assessment-point').first()).toHaveText('Band 7,5/9');
  await expect(card).not.toContainText('/100');
});

test('LearnerProgressView renders 4 Efficacy KPIs, Dumbbell, ScoreTrend, EffortBreakdown, single-assessment and IELTS scales', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));
  const planId = '00000000-0000-4000-8000-000000000390';
  let scenario: 'multi' | 'single' | 'ielts' = 'multi';

  const a1 = {
    id: '00000000-0000-4000-8000-000000000491',
    enrollment_id: enrollmentId,
    assessed_at: '2026-09-05T09:00:00Z',
    created_at: '2026-09-05T09:00:00Z',
    published_at: '2026-09-05T11:00:00Z',
    status: 'published',
    supersedes_id: null,
    rubric_version: 'internal-v1',
    overall_score: 62,
    cefr_level: 'B1',
    comment: 'Đầu vào.',
    version: 1,
    scores: [
      { skill: 'listening', score: 60, rationale: '' },
      { skill: 'speaking', score: 58, rationale: '' },
      { skill: 'reading', score: 66, rationale: '' },
      { skill: 'writing', score: 64, rationale: '' },
    ],
  };

  const a2 = {
    id: '00000000-0000-4000-8000-000000000492',
    enrollment_id: enrollmentId,
    assessed_at: '2026-10-01T09:00:00Z',
    created_at: '2026-10-01T09:00:00Z',
    published_at: '2026-10-01T11:00:00Z',
    status: 'published',
    supersedes_id: null,
    rubric_version: 'internal-v1',
    overall_score: 70,
    cefr_level: 'B2',
    comment: 'Giữa kỳ.',
    version: 1,
    scores: [
      { skill: 'listening', score: 70, rationale: '' },
      { skill: 'speaking', score: 68, rationale: '' },
      { skill: 'reading', score: 74, rationale: '' },
      { skill: 'writing', score: 68, rationale: '' },
    ],
  };

  const a3 = {
    id: '00000000-0000-4000-8000-000000000493',
    enrollment_id: enrollmentId,
    assessed_at: '2026-10-22T09:00:00Z',
    created_at: '2026-10-22T09:00:00Z',
    published_at: '2026-10-22T12:00:00Z',
    status: 'published',
    supersedes_id: null,
    rubric_version: 'internal-v1',
    overall_score: 77,
    cefr_level: 'B2',
    comment: 'Cuối chặng.',
    version: 1,
    scores: [
      { skill: 'listening', score: 78, rationale: '' },
      { skill: 'speaking', score: 75, rationale: '' },
      { skill: 'reading', score: 81, rationale: '' },
      { skill: 'writing', score: 74, rationale: '' },
    ],
  };

  const ieltsRubricMeta = {
    version: 'ielts-academic-v1',
    program: 'ielts_academic',
    title: 'IELTS Academic',
    scale_min: 0,
    scale_max: 9,
    step: 0.5,
    unit_label: 'band',
    aggregation_rule: 'mean_half_band',
    review_status: 'approved',
  };

  const i1 = {
    id: '00000000-0000-4000-8000-000000000494',
    enrollment_id: enrollmentId,
    assessed_at: '2026-09-10T09:00:00Z',
    created_at: '2026-09-10T09:00:00Z',
    published_at: '2026-09-10T11:00:00Z',
    status: 'published',
    supersedes_id: null,
    rubric_version: 'ielts-academic-v1',
    rubric: ieltsRubricMeta,
    overall_score: 6.0,
    cefr_level: 'B2',
    comment: 'Đầu vào IELTS.',
    version: 1,
    scores: [
      { skill: 'listening', score: 6.0, rationale: '' },
      { skill: 'speaking', score: 5.5, rationale: '' },
      { skill: 'reading', score: 6.5, rationale: '' },
      { skill: 'writing', score: 6.0, rationale: '' },
    ],
  };

  const i2 = {
    id: '00000000-0000-4000-8000-000000000495',
    enrollment_id: enrollmentId,
    assessed_at: '2026-10-22T09:00:00Z',
    created_at: '2026-10-22T09:00:00Z',
    published_at: '2026-10-22T12:00:00Z',
    status: 'published',
    supersedes_id: null,
    rubric_version: 'ielts-academic-v1',
    rubric: ieltsRubricMeta,
    overall_score: 7.0,
    cefr_level: 'C1',
    comment: 'Tái đánh giá IELTS.',
    version: 1,
    scores: [
      { skill: 'listening', score: 7.5, rationale: '' },
      { skill: 'speaking', score: 6.5, rationale: '' },
      { skill: 'reading', score: 7.5, rationale: '' },
      { skill: 'writing', score: 6.5, rationale: '' },
    ],
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/rubrics')
      return route.fulfill({
        json: { items: [{ ...ieltsRubricMeta, active: true, criteria: [] }] },
      });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/assessments') {
      const items = scenario === 'single' ? [a1] : scenario === 'ielts' ? [i2, i1] : [a3, a2, a1];
      return route.fulfill({ json: { items, next_cursor: null } });
    }
    if (path === '/enrollments/' + enrollmentId + '/learning-plans') {
      return route.fulfill({
        json: {
          items: [
            {
              id: planId,
              enrollment_id: enrollmentId,
              source_assessment_id: scenario === 'ielts' ? i1.id : a1.id,
              revision: 2,
              status: 'published',
              goal: 'Nâng điểm tổng thể 4 kỹ năng',
              version: 1,
              created_at: '2026-09-06T08:00:00Z',
              published_at: '2026-09-07T08:00:00Z',
              retired_at: null,
              items: [
                {
                  id: '00000000-0000-4000-8000-000000000391',
                  sequence_no: 1,
                  skill: 'listening',
                  objective: 'Nghe học thuật',
                  target_score: scenario === 'ielts' ? 7.5 : 82,
                  target_date: '2026-11-10',
                },
                {
                  id: '00000000-0000-4000-8000-000000000392',
                  sequence_no: 2,
                  skill: 'speaking',
                  objective: 'Phản xạ Part 3',
                  target_score: scenario === 'ielts' ? 7.0 : 80,
                  target_date: '2026-11-25',
                },
              ],
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/learning-plans/${planId}/stage-progress`)
      return route.fulfill({
        json: {
          plan_id: planId,
          as_of_date: '2026-10-24',
          prior_completed_count: 1,
          suggested_mode: null,
          recommendation: 'continue_plan',
          summary: {
            total: 2,
            completed: 1,
            in_progress: 1,
            not_started: 0,
            overdue: 0,
            completion_percent: 50,
          },
          items: [],
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/reassessment-checkpoints')
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000990',
              enrollment_id: enrollmentId,
              rubric_version: 'internal-v1',
              status: 'completed',
              trigger_kind: 'date',
              due_date: '2026-10-25',
              comparison: {
                latest: { assessed_at: '2026-10-22T09:00:00Z' },
              },
            },
          ],
        },
      });
    if (path === '/enrollments/' + enrollmentId + '/progress') {
      if (scenario === 'single') {
        return route.fulfill({
          json: {
            rubric_version: 'internal-v1',
            comparison_available: false,
            baseline: a1,
            latest: a1,
            skills: [
              { skill: 'listening', baseline: 60, latest: 60, delta: 0 },
              { skill: 'speaking', baseline: 58, latest: 58, delta: 0 },
              { skill: 'reading', baseline: 66, latest: 66, delta: 0 },
              { skill: 'writing', baseline: 64, latest: 64, delta: 0 },
            ],
            lessons: { completed: 3, no_show: 0, cancelled: 0, rescheduled: 0, scheduled: 2 },
            assignments: { assigned: 4, submitted: 4, reviewed: 3 },
          },
        });
      }
      if (scenario === 'ielts') {
        return route.fulfill({
          json: {
            rubric_version: 'ielts-academic-v1',
            rubric: ieltsRubricMeta,
            comparison_available: true,
            baseline: i1,
            latest: i2,
            skills: [
              { skill: 'listening', baseline: 6.0, latest: 7.5, delta: 1.5 },
              { skill: 'speaking', baseline: 5.5, latest: 6.5, delta: 1.0 },
              { skill: 'reading', baseline: 6.5, latest: 7.5, delta: 1.0 },
              { skill: 'writing', baseline: 6.0, latest: 6.5, delta: 0.5 },
            ],
            lessons: { completed: 8, no_show: 0, cancelled: 1, rescheduled: 1, scheduled: 2 },
            assignments: { assigned: 10, submitted: 9, reviewed: 8 },
          },
        });
      }
      return route.fulfill({
        json: {
          rubric_version: 'internal-v1',
          comparison_available: true,
          baseline: a1,
          latest: a3,
          skills: [
            { skill: 'listening', baseline: 60, latest: 78, delta: 18 },
            { skill: 'speaking', baseline: 58, latest: 75, delta: 17 },
            { skill: 'reading', baseline: 66, latest: 81, delta: 15 },
            { skill: 'writing', baseline: 64, latest: 74, delta: 10 },
          ],
          lessons: { completed: 10, no_show: 0, cancelled: 1, rescheduled: 1, scheduled: 3 },
          assignments: { assigned: 12, submitted: 11, reviewed: 10 },
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  // 1. Multi-assessment state: 4 KPI tiles, Dumbbell, ScoreTrend toggle & point selector, EffortBreakdown
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/tien-bo?ho-so=${enrollmentId}`);

  const kpiStrip = page.getByRole('group', { name: 'Chỉ số hiệu quả lộ trình', exact: true });
  await expect(kpiStrip).toBeVisible();
  await expect(kpiStrip.getByText('Tăng trưởng thực', { exact: true })).toBeVisible();
  await expect(kpiStrip.getByText('Kỹ năng tiến bộ rõ nhất', { exact: true })).toBeVisible();
  await expect(kpiStrip.getByText('Chuyên cần & Bài tập', { exact: true })).toBeVisible();
  await expect(kpiStrip.getByText('Mục tiêu lộ trình', { exact: true })).toBeVisible();
  await expect(kpiStrip.getByText('1/2 mục tiêu', { exact: true })).toBeVisible();

  const comparison = page.locator('.learning-comparison');
  await expect(comparison.locator('[data-slot="chart"] svg.recharts-surface')).toHaveCount(1);
  await expect(comparison.getByRole('region', { name: 'Kỹ năng Nghe', exact: true })).toBeVisible();
  await expect(comparison.getByText('Tăng 18 điểm', { exact: true }).first()).toBeVisible();

  const skillsModeBtn = comparison.getByRole('radio', { name: '4 kỹ năng', exact: true });
  await skillsModeBtn.click();
  await expect(skillsModeBtn).toHaveAttribute('data-state', 'on');

  const pointSelector = comparison.getByRole('group', {
    name: 'Chọn mốc đánh giá trên xu hướng',
    exact: true,
  });
  await pointSelector.getByRole('button').first().click();
  await expect(pointSelector.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');

  const effortCard = page.getByRole('region', { name: 'Buổi học và bài tập', exact: true });
  await expect(effortCard.getByText('Buổi đã học', { exact: true })).toBeVisible();
  await expect(effortCard.getByText('Bài tập đã chấm', { exact: true })).toBeVisible();

  expect(
    await contrastRatio(page.locator('.learning-links a[aria-current="page"]')),
  ).toBeGreaterThanOrEqual(4.5);

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const vw = await page.evaluate(() => document.documentElement.clientWidth);
        return page.evaluate((w) => document.documentElement.scrollWidth <= w, vw);
      })
      .toBe(true)
      .catch(async (err) => {
        const culprits = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          return Array.from(document.querySelectorAll('body *'))
            .filter((el) => el.getBoundingClientRect().right > vw + 1)
            .slice(0, 10)
            .map((el) => ({
              tag: el.tagName,
              cls: String(el.className || '').slice(0, 80),
              txt: (el.textContent || '').trim().slice(0, 40),
              right: Math.round(el.getBoundingClientRect().right),
              sw: document.documentElement.scrollWidth,
              vw,
            }));
        });
        throw new Error(`Overflow at ${width}px: ${JSON.stringify(culprits)} — ${String(err)}`);
      });
    const sub44 = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)),
    );
    expect(sub44, `sub-44px controls on progress at ${width}px`).toEqual([]);
    if (width !== 768) {
      await page.screenshot({
        path: resolve(folder, `student-progress-${width}.png`),
        fullPage: true,
      });
    }
  }

  // 2. Single-assessment comparison notice
  scenario = 'single';
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await expect(
    page.getByText('Mới có một lần đánh giá. Cần thêm một lần đánh giá được công bố để so sánh.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText('Chưa có so sánh', { exact: true })).toHaveCount(4);

  // 3. IELTS 0-9 scale renders without /100 anywhere in comparison
  scenario = 'ielts';
  await page.reload();
  await expect(comparison.getByText('Tăng 1,5 band', { exact: true }).first()).toBeVisible();
  await expect(comparison).not.toContainText('/100');
});

test('LearningJournalView renders Bento summary, status & preset toggles, filters, signals, and WCAG compliance', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));
  let lessonsFail = true;
  let lessonRequests = 0;

  const pageOneLessons = [
    {
      id: '00000000-0000-4000-8000-000000000701',
      enrollment_id: enrollmentId,
      student_id: studentId,
      teacher_id: teacherId,
      availability_id: '00000000-0000-4000-8000-000000000801',
      starts_at: '2026-10-22T12:00:00.000Z',
      ends_at: '2026-10-22T13:00:00.000Z',
      status: 'completed',
      lesson_kind: 'regular',
      meeting_url: null,
      cancellation_policy: null,
      cancellation_reason: null,
      cancelled_at: null,
      ended_at: '2026-10-22T13:00:00.000Z',
      version: 1,
      created_at: '2026-10-18T00:00:00.000Z',
      rescheduled_from_id: null,
      reschedule_count: 1,
      series_id: null,
      has_notes: true,
      has_feedback: true,
    },
    {
      id: '00000000-0000-4000-8000-000000000702',
      enrollment_id: enrollmentId,
      student_id: studentId,
      teacher_id: teacherId,
      availability_id: '00000000-0000-4000-8000-000000000802',
      starts_at: '2026-10-20T12:00:00.000Z',
      ends_at: '2026-10-20T13:00:00.000Z',
      status: 'completed',
      lesson_kind: 'diagnostic',
      meeting_url: null,
      cancellation_policy: null,
      cancellation_reason: null,
      cancelled_at: null,
      ended_at: '2026-10-20T13:00:00.000Z',
      version: 1,
      created_at: '2026-10-15T00:00:00.000Z',
      rescheduled_from_id: null,
      reschedule_count: 0,
      series_id: null,
      has_notes: false,
      has_feedback: false,
    },
    {
      id: '00000000-0000-4000-8000-000000000703',
      enrollment_id: enrollmentId,
      student_id: studentId,
      teacher_id: teacherId,
      availability_id: '00000000-0000-4000-8000-000000000803',
      starts_at: '2026-10-12T12:00:00.000Z',
      ends_at: '2026-10-12T13:00:00.000Z',
      status: 'cancelled',
      lesson_kind: 'regular',
      meeting_url: null,
      cancellation_policy: 'refundable',
      cancellation_reason: 'Bận lịch công tác đột xuất.',
      cancelled_at: '2026-10-11T09:00:00.000Z',
      ended_at: null,
      version: 1,
      created_at: '2026-10-08T00:00:00.000Z',
      rescheduled_from_id: null,
      reschedule_count: 0,
      series_id: null,
    },
    {
      id: '00000000-0000-4000-8000-000000000704',
      enrollment_id: enrollmentId,
      student_id: studentId,
      teacher_id: teacherId,
      availability_id: '00000000-0000-4000-8000-000000000804',
      starts_at: '2026-10-26T12:00:00.000Z',
      ends_at: '2026-10-26T13:00:00.000Z',
      status: 'scheduled',
      lesson_kind: 'regular',
      meeting_url: 'https://meet.example.com/room',
      cancellation_policy: null,
      cancellation_reason: null,
      cancelled_at: null,
      ended_at: null,
      version: 1,
      created_at: '2026-10-20T00:00:00.000Z',
      rescheduled_from_id: null,
      reschedule_count: 0,
      series_id: null,
    },
  ];

  const pageTwoLessons = [
    {
      id: '00000000-0000-4000-8000-000000000705',
      enrollment_id: enrollmentId,
      student_id: studentId,
      teacher_id: teacherId,
      availability_id: '00000000-0000-4000-8000-000000000805',
      starts_at: '2026-09-28T12:00:00.000Z',
      ends_at: '2026-09-28T13:00:00.000Z',
      status: 'no_show',
      lesson_kind: 'regular',
      meeting_url: null,
      cancellation_policy: null,
      cancellation_reason: null,
      cancelled_at: null,
      ended_at: '2026-09-28T13:00:00.000Z',
      version: 1,
      created_at: '2026-09-25T00:00:00.000Z',
      rescheduled_from_id: null,
      reschedule_count: 0,
      series_id: null,
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const reqUrl = new URL(route.request().url());
    const path = reqUrl.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/lessons') {
      lessonRequests += 1;
      if (lessonsFail) {
        return route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
        });
      }
      const cursor = reqUrl.searchParams.get('cursor');
      if (cursor === 'page-2') {
        return route.fulfill({ json: { items: pageTwoLessons, next_cursor: null } });
      }
      return route.fulfill({ json: { items: pageOneLessons, next_cursor: 'page-2' } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/lich-su-hoc?ho-so=${enrollmentId}`);

  // 1. Error recovery restores focus to #journal-results-title
  await expect(page.getByRole('alert')).toBeVisible();
  lessonsFail = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Buổi học trong khoảng đã chọn', exact: true }),
  ).toBeFocused();

  // 2. Bento summary + multi-page rows + signals (excluding scheduled)
  const summaryGroup = page.getByRole('group', { name: 'Tổng hợp buổi học', exact: true });
  await expect(summaryGroup).toBeVisible();
  await expect(summaryGroup.getByText('2 buổi', { exact: true }).first()).toBeVisible();
  await expect(summaryGroup.getByText('2 giờ', { exact: true })).toBeVisible();
  await expect(summaryGroup.getByText('1/2', { exact: true })).toBeVisible();

  await expect(page.getByRole('link', { name: 'Xem buổi học', exact: true })).toHaveCount(4);
  await expect(page.getByText('Có nhận xét', { exact: true })).toBeVisible();
  await expect(page.getByText('Đánh giá đầu vào', { exact: true })).toBeVisible();
  await expect(page.getByText('Hoàn buổi giữ chỗ', { exact: true })).toBeVisible();
  await expect(page.getByText('Tháng 10/2026 · 3 buổi', { exact: true })).toBeVisible();
  await expect(page.getByText('Tháng 09/2026 · 1 buổi', { exact: true })).toBeVisible();

  const journalCard = page.getByRole('region', { name: 'Lịch sử buổi học', exact: true });

  // 3. Status ToggleGroup filters list & resets cleanly
  await journalCard.getByRole('radio', { name: 'Hoàn thành (2)', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Xem buổi học', exact: true })).toHaveCount(2);
  await journalCard.getByRole('radio', { name: 'Tất cả (4)', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Xem buổi học', exact: true })).toHaveCount(4);

  // 4. WCAG contrast & 5 responsive widths + 44px touch targets
  expect(
    await contrastRatio(page.locator('.learning-links a[aria-current="page"]')),
  ).toBeGreaterThanOrEqual(4.5);

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const vw = await page.evaluate(() => document.documentElement.clientWidth);
        return page.evaluate((w) => document.documentElement.scrollWidth <= w, vw);
      })
      .toBe(true);
    const sub44 = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)),
    );
    expect(sub44, `sub-44px controls on journal at ${width}px`).toEqual([]);
    if (width === 1440 || width === 390) {
      await page.screenshot({
        path: resolve(folder, `student-journal-${width}.png`),
        fullPage: true,
      });
    }
  }

  // 5. Preset range toggle updates URL params cleanly & preserves keyboard Tab order
  await page.setViewportSize({ width: 1440, height: 900 });
  const presetPageTwoDone = page.waitForResponse(
    (res) => res.url().includes('/api/v1/lessons') && res.url().includes('cursor=page-2'),
  );
  await journalCard.getByRole('radio', { name: '7 ngày', exact: true }).click();
  await expect(page).toHaveURL(/tu=2026-10-18/);
  await expect(page).toHaveURL(/den=2026-10-24/);
  await presetPageTwoDone;

  const beforeValidationRequests = lessonRequests;
  const fromInput = page.getByLabel('Từ ngày', { exact: true });
  const toInput = page.getByLabel('Đến ngày', { exact: true });
  await fromInput.focus();
  for (
    let step = 0;
    step < 5 && !(await toInput.evaluate((el) => el === document.activeElement));
    step++
  ) {
    await page.keyboard.press('Tab');
  }
  await expect(toInput).toBeFocused();
  for (
    let step = 0;
    step < 5 &&
    !(await page
      .getByRole('button', { name: 'Xem lịch sử', exact: true })
      .evaluate((el) => el === document.activeElement));
    step++
  ) {
    await page.keyboard.press('Tab');
  }
  await expect(page.getByRole('button', { name: 'Xem lịch sử', exact: true })).toBeFocused();

  await fromInput.fill('2026-01-01');
  await toInput.fill('2026-01-31');
  await page.getByRole('button', { name: 'Xem lịch sử', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(/không quá 30 ngày/);
  expect(lessonRequests).toBe(beforeValidationRequests);
  await expect(fromInput).toHaveValue('2026-01-01');
});

test('LearnerAssignmentsView renders KPIs, status ToggleGroup, skill chips, urgency order, detail AI CTA, and WCAG compliance', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));

  const assignmentsFixture = [
    {
      id: '00000000-0000-4000-8000-000000000901',
      enrollment_id: enrollmentId,
      lesson_id: null,
      teacher_id: teacherId,
      title: 'Tóm tắt bài đọc học thuật',
      instructions: 'Đọc đoạn văn về đô thị xanh và trả lời 5 câu hỏi.',
      focus_skill: 'reading',
      due_at: '2026-10-21T11:00:00.000Z',
      action_due_at: '2026-10-21T11:00:00.000Z',
      submission_state: 'reviewed',
      version: 1,
      created_at: '2026-10-15T00:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000902',
      enrollment_id: enrollmentId,
      lesson_id: null,
      teacher_id: teacherId,
      title: 'Ghi âm trả lời Cue Card Part 2',
      instructions: 'Thu âm 2 phút chủ đề thói quen học tập buổi sáng.',
      focus_skill: 'speaking',
      due_at: '2026-10-22T11:00:00.000Z',
      action_due_at: '2026-10-22T11:00:00.000Z',
      submission_state: 'not_submitted',
      version: 1,
      created_at: '2026-10-18T00:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000903',
      enrollment_id: enrollmentId,
      lesson_id: null,
      teacher_id: teacherId,
      title: 'Sửa bài luận Task 2 về giao thông',
      instructions: 'Bổ sung lập luận đoạn thân bài số 2.',
      focus_skill: 'writing',
      due_at: '2026-10-25T11:00:00.000Z',
      action_due_at: '2026-10-25T11:00:00.000Z',
      submission_state: 'revision_requested',
      version: 1,
      created_at: '2026-10-19T00:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000904',
      enrollment_id: enrollmentId,
      lesson_id: null,
      teacher_id: teacherId,
      title: 'Nghe chép chính tả Section 3',
      instructions: 'Hoàn thành bảng tóm tắt thảo luận học thuật.',
      focus_skill: 'listening',
      due_at: '2026-10-29T11:00:00.000Z',
      action_due_at: '2026-10-29T11:00:00.000Z',
      submission_state: 'not_submitted',
      version: 1,
      created_at: '2026-10-20T00:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000905',
      enrollment_id: enrollmentId,
      lesson_id: null,
      teacher_id: teacherId,
      title: 'Bài viết mô tả biểu đồ Task 1',
      instructions: 'Viết 160 từ phân tích xu hướng dữ liệu.',
      focus_skill: 'writing',
      due_at: '2026-10-26T11:00:00.000Z',
      action_due_at: '2026-10-26T11:00:00.000Z',
      submission_state: 'submitted',
      version: 1,
      created_at: '2026-10-21T00:00:00.000Z',
    },
  ];
  let returnEmpty = false;

  await page.route('**/api/v1/**', async (route) => {
    const reqUrl = new URL(route.request().url());
    const path = reqUrl.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === '/assignments')
      return route.fulfill({
        json: { items: returnEmpty ? [] : assignmentsFixture, next_cursor: null },
      });
    if (path === '/assignments/00000000-0000-4000-8000-000000000902') {
      return route.fulfill({ json: assignmentsFixture[1] });
    }
    if (path === '/assignments/00000000-0000-4000-8000-000000000902/submission') {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/bai-tap?ho-so=${enrollmentId}`);

  // 1. Verify KPI cards + cross-link
  const overview = page.getByRole('group', { name: 'Tổng quan bài tập', exact: true });
  await expect(overview).toBeVisible();
  await expect(overview.getByText('3 bài', { exact: true })).toBeVisible();
  await expect(overview.getByText('1 bài quá hạn', { exact: true })).toBeVisible();
  await expect(overview.getByText('2 bài', { exact: true })).toBeVisible();
  await expect(overview.getByText('1 bài', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Tự luyện AI', exact: true }).last()).toHaveAttribute(
    'href',
    `/student/tu-luyen?ho-so=${enrollmentId}`,
  );

  // 2. Verify urgency ordering: overdue speaking first, then revision writing
  const taskLinks = page.locator('.task-link');
  await expect(taskLinks).toHaveCount(5);
  await expect(taskLinks.nth(0)).toContainText('Ghi âm trả lời Cue Card Part 2');
  await expect(taskLinks.nth(1)).toContainText('Sửa bài luận Task 2 về giao thông');

  // 3. Status ToggleGroup + Skill filter chips
  const listCard = page.getByRole('region', { name: 'Danh sách bài tập', exact: true });
  await listCard.getByRole('radio', { name: 'Cần làm (3)', exact: true }).click();
  await expect(taskLinks).toHaveCount(3);
  await listCard.getByRole('radio', { name: 'Đã chấm (1)', exact: true }).click();
  await expect(taskLinks).toHaveCount(1);
  await listCard.getByRole('radio', { name: 'Tất cả (5)', exact: true }).click();
  await listCard.getByRole('button', { name: 'Viết', exact: true }).click();
  await expect(taskLinks).toHaveCount(2);
  await listCard.getByRole('button', { name: 'Tất cả kỹ năng', exact: true }).click();
  await expect(taskLinks).toHaveCount(5);

  // 4. WCAG contrast & 5 responsive viewports + 44px touch targets
  expect(
    await contrastRatio(page.locator('nav.nav-dock a[aria-current="page"]')),
  ).toBeGreaterThanOrEqual(4.5);

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const vw = await page.evaluate(() => document.documentElement.clientWidth);
        return page.evaluate((w) => document.documentElement.scrollWidth <= w, vw);
      })
      .toBe(true);
    const sub44 = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)),
    );
    expect(sub44, `sub-44px controls on assignments at ${width}px`).toEqual([]);
    if (width === 1440 || width === 390) {
      await page.screenshot({
        path: resolve(folder, `student-assignments-${width}.png`),
        fullPage: true,
      });
    }
  }

  // 5. Navigate to student assignment detail & verify 1-click skill AI CTA
  await page.setViewportSize({ width: 1440, height: 900 });
  await taskLinks.first().click();
  await expect(page).toHaveURL(/\/student\/bai-tap\/00000000-0000-4000-8000-000000000902/);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(page.getByTestId('learner-focus-return')).toBeVisible();
  await expect(page.locator('.learner-fleet-rail')).toHaveCount(0);
  const aiSkillCta = page.getByRole('link', { name: 'Luyện Nói với AI', exact: true });
  await expect(aiSkillCta).toHaveAttribute('href', `/student/tu-luyen/noi?ho-so=${enrollmentId}`);
  await page.screenshot({
    path: resolve(folder, 'student-assignment-detail-1440.png'),
    fullPage: true,
  });

  // 6. Verify empty state copy when no assignments exist
  returnEmpty = true;
  await page.goto(`/student/bai-tap?ho-so=${enrollmentId}`);
  await expect(page.getByText('Bạn chưa có bài tập được giao.', { exact: true })).toBeVisible();
});

test('AiPracticeWorkspace and 3-mode FSRS Focus Study Player pass interactions, previews, shortcuts, and WCAG compliance', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-24T10:00:00Z'));

  const practiceRubric = {
    version: 'ielts-academic-v1',
    title: 'IELTS Academic Band',
    scale_type: 'band',
    scale_min: 0,
    scale_max: 9,
    step: 0.5,
    unit_label: 'band',
  };

  let consentAllowed = true;
  let consentVersion = 1;
  const reviewRatingsSent: string[] = [];

  const reviewCards = [
    {
      id: '00000000-0000-4000-8000-000000000a01',
      enrollment_id: enrollmentId,
      student_id: studentId,
      source_type: 'ai_practice_error',
      skill: 'writing',
      category: 'grammar',
      prompt_front: 'Sửa câu lỗi: "The number of students have increased rapidly."',
      answer_back:
        'The number of students has increased rapidly. — Dùng động từ số ít với "the number of".',
      example_sentence: null,
      leitner_box: 1,
      fsrs_state: 'new',
      fsrs_stability: 0,
      fsrs_difficulty: 0,
      fsrs_retrievability: 1,
      interval_previews: {
        again: { interval_days: 0, interval_minutes: 1, next_state: 'learning', next_box: 1 },
        hard: { interval_days: 0, interval_minutes: 6, next_state: 'learning', next_box: 1 },
        good: { interval_days: 0, interval_minutes: 10, next_state: 'learning', next_box: 2 },
        easy: { interval_days: 8, interval_minutes: null, next_state: 'review', next_box: 3 },
      },
      due_at: '2026-10-24T09:00:00.000Z',
      is_due: true,
      last_reviewed_at: null,
      review_count: 0,
      lapse_count: 0,
      status: 'active',
      created_at: '2026-10-22T00:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000a02',
      enrollment_id: enrollmentId,
      student_id: studentId,
      source_type: 'lesson_takeaway',
      skill: 'speaking',
      category: 'vocabulary',
      prompt_front: 'Ôn cụm từ "strike a balance"',
      answer_back: 'cân bằng giữa hai yếu tố đối lập',
      example_sentence: 'Working parents strive to strike a balance between career and family.',
      leitner_box: 2,
      fsrs_state: 'review',
      fsrs_stability: 4.5,
      fsrs_difficulty: 5.1,
      fsrs_retrievability: 0.88,
      interval_previews: {
        again: { interval_days: 0, interval_minutes: 5, next_state: 'relearning', next_box: 1 },
        hard: { interval_days: 4, interval_minutes: null, next_state: 'review', next_box: 2 },
        good: { interval_days: 9, interval_minutes: null, next_state: 'review', next_box: 3 },
        easy: { interval_days: 15, interval_minutes: null, next_state: 'review', next_box: 3 },
      },
      due_at: '2026-10-24T09:30:00.000Z',
      is_due: true,
      last_reviewed_at: '2026-10-20T09:30:00.000Z',
      review_count: 2,
      lapse_count: 0,
      status: 'active',
      created_at: '2026-10-20T00:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000a03',
      enrollment_id: enrollmentId,
      student_id: studentId,
      source_type: 'lesson_error',
      skill: 'reading',
      category: 'comprehension',
      prompt_front: 'Phân biệt "mitigate" và "exacerbate" trong bài đọc môi trường',
      answer_back: 'mitigate — Làm giảm nhẹ tác động tiêu cực.',
      example_sentence: 'Green corridors help mitigate urban heat.',
      leitner_box: 2,
      fsrs_state: 'learning',
      fsrs_stability: 2.3,
      fsrs_difficulty: 4.8,
      fsrs_retrievability: 0.91,
      interval_previews: {
        again: { interval_days: 0, interval_minutes: 1, next_state: 'learning', next_box: 1 },
        hard: { interval_days: 1, interval_minutes: null, next_state: 'learning', next_box: 2 },
        good: { interval_days: 3, interval_minutes: null, next_state: 'review', next_box: 2 },
        easy: { interval_days: 7, interval_minutes: null, next_state: 'review', next_box: 3 },
      },
      due_at: '2026-10-24T09:45:00.000Z',
      is_due: true,
      last_reviewed_at: '2026-10-22T09:45:00.000Z',
      review_count: 1,
      lapse_count: 0,
      status: 'active',
      created_at: '2026-10-21T00:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000a04',
      enrollment_id: enrollmentId,
      student_id: studentId,
      source_type: 'ai_practice_error',
      skill: 'listening',
      category: 'vocabulary',
      prompt_front: 'Cụm từ chỉ thay đổi lịch đột xuất trong hội thoại Section 1',
      answer_back: 'rescheduled until Friday — Dời lịch sang thứ Sáu.',
      example_sentence: 'The workshop has been rescheduled until Friday morning.',
      leitner_box: 3,
      fsrs_state: 'review',
      fsrs_stability: 8.2,
      fsrs_difficulty: 4.2,
      fsrs_retrievability: 0.94,
      interval_previews: {
        again: { interval_days: 0, interval_minutes: 5, next_state: 'relearning', next_box: 1 },
        hard: { interval_days: 8, interval_minutes: null, next_state: 'review', next_box: 3 },
        good: { interval_days: 16, interval_minutes: null, next_state: 'review', next_box: 4 },
        easy: { interval_days: 28, interval_minutes: null, next_state: 'review', next_box: 4 },
      },
      due_at: '2026-10-25T10:00:00.000Z',
      is_due: false,
      last_reviewed_at: '2026-10-18T10:00:00.000Z',
      review_count: 3,
      lapse_count: 0,
      status: 'active',
      created_at: '2026-10-18T00:00:00.000Z',
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const reqUrl = new URL(route.request().url());
    const path = reqUrl.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === `/enrollments/${enrollmentId}/ai-consent`) {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as { allowed: boolean; version: number };
        consentAllowed = body.allowed;
        consentVersion += 1;
      }
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          allowed: consentAllowed,
          can_update: true,
          version: consentVersion,
          updated_at: '2026-10-24T09:00:00Z',
        },
      });
    }
    if (path === '/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          practice_access: 'full',
          ai_enabled: true,
          execution_mode: 'live',
          daily_used: 2,
          daily_limit: 10,
          audio_mode: 'provider_audio',
          supported_audio_mimes: ['audio/wav', 'audio/webm'],
          resolved_rubric: practiceRubric,
          due_review_count: 3,
          mastered_review_count: 1,
          weakest_skills: [
            {
              skill: 'writing',
              latest_score: 6.0,
              scale_max: 9,
              unit_label: 'band',
              rationale: 'Cần củng cố câu phức và sự hòa hợp chủ-vị.',
            },
            {
              skill: 'speaking',
              latest_score: 6.5,
              scale_max: 9,
              unit_label: 'band',
              rationale: 'Mở rộng collocation chủ đề đời sống.',
            },
          ],
          active_goals: [],
          recent_errors: [],
          recent_takeaways: [],
          recommendations: [
            {
              recommendation_id: 'rec-writing-1',
              skill: 'writing',
              mode: 'error_drill',
              difficulty_band: 'core',
              writing_task_type: 'ielts_writing_task2',
              speaking_part_kind: null,
              focus_goal_id: null,
              source_lesson_error_id: null,
              source_takeaway_id: null,
              topic_title: 'Luyện sửa lỗi hòa hợp chủ-vị trong Task 2',
              rationale: 'Tập trung các mẫu câu dễ mất điểm ở tiêu chí Grammatical Range.',
              runnable: true,
            },
          ],
        },
      });
    }
    if (path === '/ai-practice/review-cards') {
      return route.fulfill({
        json: {
          items: reviewCards,
          next_cursor: null,
          summary: {
            due_count: 3,
            mastered_count: 1,
            box_counts: { box_1: 1, box_2: 2, box_3: 1, box_4: 0, box_5: 0 },
            fsrs_counts: { new_count: 1, learning_count: 1, relearning_count: 0, review_count: 2 },
          },
        },
      });
    }
    if (path.startsWith('/ai-practice/review-cards/') && path.endsWith('/reviews')) {
      const body = route.request().postDataJSON() as { rating: string };
      reviewRatingsSent.push(body.rating);
      return route.fulfill({
        json: {
          card: { ...reviewCards[0], leitner_box: 2, fsrs_state: 'learning', fsrs_stability: 2.31 },
          previous_box: 1,
          next_box: 2,
          interval_days: 0,
          interval_minutes: 10,
          fsrs_state: 'learning',
          fsrs_stability: 2.31,
          fsrs_difficulty: 4.9,
          mastered: false,
        },
      });
    }
    if (path === '/ai-practice/sessions') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/tu-luyen?ho-so=${enrollmentId}`);

  // 1. Minimal default canvas: AI Consent & KPI cards tucked inside Settings popover, no empty workspace card
  await expect(page.getByTestId('ai-consent-card')).toHaveCount(0);
  await expect(page.getByText('Chưa chọn bài tự luyện')).toHaveCount(0);

  await page.getByTestId('ai-practice-settings-btn').click();
  const consentCard = page.getByTestId('ai-consent-card');
  await expect(consentCard).toContainText('Quyền đồng thuận AI: Đang bật');
  await expect(page.getByText('2 / 10', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cài đặt tài khoản', exact: true })).toHaveAttribute(
    'href',
    '/student/ho-so',
  );
  await page.getByTestId('ai-consent-toggle-btn').click();
  await expect(page.getByTestId('ai-consent-off-banner')).toBeVisible();
  await page.getByTestId('ai-consent-toggle-btn').click();
  await expect(consentCard).toContainText('Quyền đồng thuận AI: Đang bật');
  await page.keyboard.press('Escape');

  // 2. Streamlined dashboard hub (/student/tu-luyen) launches standalone Focus Page (/student/tu-luyen/viet) with progressive "Tùy chỉnh" drawer
  await expect(page.locator('.learner-folder-tabs')).toHaveCount(0);
  const railNav = page.locator('.learner-fleet-rail nav.nav-dock');
  await expect(railNav.getByRole('link', { name: 'Chọn ôn tập', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(railNav.getByRole('link', { name: 'Thi & Luyện đề', exact: true })).toBeVisible();
  await page.getByTestId('study-hub-skill-writing').click();
  await expect(page).toHaveURL(/\/student\/tu-luyen\/viet/);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(page.locator('.learner-fleet-rail')).toHaveCount(0);
  await expect(page.getByTestId('learner-focus-return')).toBeVisible();

  const creatorRegion = page.getByRole('region', {
    name: 'Tự chọn cấu hình phiên luyện tập',
    exact: true,
  });
  await expect(
    creatorRegion.getByRole('heading', { name: 'Tạo bài Viết mới', exact: true }),
  ).toBeVisible();
  await expect(creatorRegion.getByRole('button', { name: 'Nghe', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Gợi ý bài tự luyện', exact: true }),
  ).not.toContainText('Nói 6.5/9');
  const customizeBtn = creatorRegion.getByRole('button', { name: 'Tùy chỉnh', exact: true });
  await expect(customizeBtn).toHaveAttribute('aria-expanded', 'false');
  await customizeBtn.click();
  await expect(customizeBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(creatorRegion.getByLabel('Dạng bài Viết', { exact: true })).toHaveValue(
    'ielts_writing_task2',
  );
  await customizeBtn.click();

  await expect(page.getByTestId('practice-review-deck')).toHaveCount(0);

  // 3. WCAG contrast + 5 responsive viewports + 44px touch targets on standalone Ôn Viết Focus Page
  expect(await contrastRatio(page.getByTestId('learner-focus-return'))).toBeGreaterThanOrEqual(4.5);

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const vw = await page.evaluate(() => document.documentElement.clientWidth);
        return page.evaluate((w) => document.documentElement.scrollWidth <= w, vw);
      })
      .toBe(true);
    const sub44 = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)),
    );
    expect(sub44, `sub-44px controls on ai-practice at ${width}px`).toEqual([]);
    if (width === 1440 || width === 390) {
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        window.scrollTo(0, 0);
      });
      await page.screenshot({
        path: resolve(folder, `student-practice-${width}.png`),
        fullPage: true,
      });
    }
  }

  // 4. Dedicated Ôn tập dock (/student/on-tap): FSRS Focus Study Player + 3 modes + live interval previews + keyboard shortcuts
  await page.setViewportSize({ width: 1440, height: 900 });
  const practiceUrl = new URL(page.url());
  await page.goto(`/student/on-tap${practiceUrl.search}`);
  await expect(page).toHaveURL(/\/student\/on-tap/);

  const deck = page.getByTestId('practice-review-deck');
  await expect(deck).toBeVisible();
  await expect(deck.getByTestId('fsrs-summary')).toContainText('3 đến hạn');
  const focusCard = deck.getByTestId('fsrs-focus-card');
  await expect(focusCard).toBeVisible();

  // Mode 1: Flashcard with Space reveal & shortcut '3' to rate good
  await page.locator('body').press('Space');
  await expect(focusCard.getByTestId('fsrs-card-back')).toBeVisible();
  await expect(focusCard.getByRole('button', { name: /1 · Lại.*1 phút/ })).toBeVisible();
  await expect(focusCard.getByRole('button', { name: /3 · Tốt.*10 phút/ })).toBeVisible();
  await expect(focusCard.getByRole('button', { name: /4 · Dễ.*8 ngày/ })).toBeVisible();
  await page.locator('body').press('3');
  await expect.poll(() => reviewRatingsSent).toEqual(['good']);
  await expect(deck).toContainText('Mức 1 → 2');

  // Mode 2: Trắc nghiệm (MCQ built cleanly from card distractors)
  await deck.getByRole('radio', { name: 'Trắc nghiệm', exact: true }).click();
  await expect(focusCard.getByText('Chọn đáp án đúng nhất', { exact: true })).toBeVisible();
  await focusCard
    .getByRole('button', { name: /The number of students has increased rapidly/ })
    .click();
  await expect(focusCard.getByText('Chính xác!', { exact: false })).toBeVisible();

  // Mode 3: Điền khuyết (Cloze)
  await deck.getByRole('radio', { name: 'Điền khuyết', exact: true }).click();
  await focusCard
    .getByLabel('Nhập đáp án điền khuyết', { exact: true })
    .fill('The number of students has increased rapidly.');
  await focusCard.getByRole('button', { name: 'Kiểm tra', exact: true }).click();
  await expect(focusCard.getByText('Chính xác!', { exact: false })).toBeVisible();

  // Switch back to Flashcard before viewport audit & screenshot of /student/on-tap
  await deck.getByRole('radio', { name: 'Lật thẻ', exact: true }).click();

  expect(await contrastRatio(page.getByTestId('learner-focus-return'))).toBeGreaterThanOrEqual(4.5);

  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const vw = await page.evaluate(() => document.documentElement.clientWidth);
        return page.evaluate((w) => document.documentElement.scrollWidth <= w, vw);
      })
      .toBe(true);
    const sub44 = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)),
    );
    expect(sub44, `sub-44px controls on student-review at ${width}px`).toEqual([]);
    if (width === 1440) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        window.scrollTo(0, 0);
      });
      await page.screenshot({
        path: resolve(folder, 'student-review-1440.png'),
        fullPage: true,
      });
    }
  }

  // 5. Verify AI Consent lives inside user account settings (/student/ho-so)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/ho-so');
  const consentSettings = page.getByTestId('student-ai-consent-settings');
  await expect(consentSettings).toBeVisible();
  await expect(consentSettings.getByTestId('ai-consent-card')).toContainText(
    'Quyền đồng thuận AI: Đang bật',
  );
});

test('Learner Fleet shell shows floating 3-capsule sidebar, official FluentDuo logos, and persists Light/Dark toggle with AA contrast', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 'student');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');

  const railLinks = page.locator('.learner-fleet-rail nav.nav-dock a');
  await expect(railLinks).toHaveCount(7);
  for (const link of await railLinks.all()) {
    const box = await link.boundingBox();
    expect(box && box.width >= 44 && box.height >= 44).toBe(true);
    expect(await contrastRatio(link)).toBeGreaterThanOrEqual(4.5);
  }

  // Verify slanted folder tabs & floating Gia sư AI popup launcher on /student (closed by default)
  const folderTabs = page.locator('.learner-folder-tabs a.learner-folder-tab');
  await expect(folderTabs).toHaveCount(4);
  await expect(page.getByRole('region', { name: 'Tự luyện AI giữa buổi học' })).toHaveCount(0);
  await expect(page.getByTestId('learner-ai-fab')).toBeVisible();

  // Verify quick search popover filters destinations
  await page.getByTestId('learner-quick-search').click();
  await page.getByPlaceholder(/Tìm tính năng hoặc tra từ tiếng Anh/).fill('Giáo trình');
  await expect(page.getByRole('link', { name: /Lộ trình & Giáo trình/ }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  // Open floating Gia sư AI popup and verify it persists cleanly across sub-pages
  await page.getByTestId('learner-ai-fab').click();
  await expect(page.getByRole('region', { name: 'Tự luyện AI giữa buổi học' })).toBeVisible();

  await folderTabs.getByText('Bảng học', { exact: true }).click();
  await expect(page).toHaveURL(/\/student\/bang-hoc/);
  await expect(page.getByRole('region', { name: 'Trợ lý học tập' })).toBeVisible();

  await railLinks.nth(4).click();
  await expect(page).toHaveURL(/\/student\/tu-luyen/);
  await expect(page.getByRole('region', { name: 'Trợ lý học tập' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Trợ lý học tập' })).toHaveCount(0);
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');

  const lightLogo = page.locator('header.shell-header .brand-link img');
  await expect(lightLogo).toHaveAttribute('src', '/brand/fluentduo-logo.svg');
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveAttribute(
    'data-learner-theme',
    'light',
  );

  // Switch to Dark Obsidian Mode via 1-click capsule button
  const themeBtn = page.getByTestId('learner-theme-toggle');
  await themeBtn.click();
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveAttribute(
    'data-learner-theme',
    'dark',
  );
  await expect(lightLogo).toHaveAttribute('src', '/brand/fluentduo-logo-dark.svg');
  expect(await contrastRatio(page.getByRole('heading', { level: 1 }))).toBeGreaterThanOrEqual(4.5);
  for (const link of await railLinks.all()) {
    expect(await contrastRatio(link)).toBeGreaterThanOrEqual(4.5);
  }

  // Persists across reload and handles 390px mobile zero-overflow
  await page.reload();
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveAttribute(
    'data-learner-theme',
    'dark',
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(
      () =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      { timeout: 2000 },
    )
    .toBe(true);

  // Switch back to Light Mode cleanly
  await page.getByTestId('learner-theme-toggle').click();
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveAttribute(
    'data-learner-theme',
    'light',
  );
});

test('Learner Fleet 4-skill Learning Canvases (Nghe, Noi, Doc, Viet) render 2-column layouts, interactive controls, AA contrast, and 1440px screenshots', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });

  const practiceRubric = {
    version: 'internal-v1',
    title: 'Thang nội bộ · 0–4',
    scale_type: 'numeric',
    scale_min: 0,
    scale_max: 4,
    step: 0.5,
    unit_label: 'điểm',
  };

  const listeningId = '00000000-0000-4000-8000-000000000901';
  const speakingId = '00000000-0000-4000-8000-000000000902';
  const readingId = '00000000-0000-4000-8000-000000000903';
  const writingId = '00000000-0000-4000-8000-000000000904';

  const listeningSession = {
    id: listeningId,
    enrollment_id: enrollmentId,
    skill: 'listening',
    mode: 'skill_practice',
    difficulty_band: 'core',
    writing_task_type: null,
    speaking_part_kind: null,
    topic_title: 'Hiệu chỉnh cảm biến nhiệt',
    status: 'in_progress',
    resolved_rubric: practiceRubric,
    prompt_payload: {
      skill: 'listening',
      topic_title: 'Hiệu chỉnh cảm biến nhiệt',
      difficulty_band: 'core',
      instructions: 'Nghe đoạn trao đổi kỹ thuật và trả lời các câu hỏi bên phải.',
      scenario_title: 'Hiệu chỉnh cảm biến nhiệt',
      context_preview: 'battery drift · evening calibration window · baseline logs',
      segments: [
        { speaker_label: 'Maya', text: 'Opening standup on thermal sensor calibration.' },
        {
          speaker_label: 'Alex',
          text: 'We schedule sensor calibration at night to avoid midday sunlight skewing the baseline.',
        },
        {
          speaker_label: 'Maya',
          text: 'Before sign-off, check temperature drift impact on sensor battery voltage.',
        },
      ],
      segment_count: 3,
      questions: [
        {
          question_id: 'lq1',
          prompt: 'Vì sao Maya hiệu chỉnh 12 cảm biến vào ban đêm?',
          options: [
            { key: 'A', text: 'Tránh nắng trưa làm lệch dữ liệu gốc' },
            { key: 'B', text: 'Máy chủ nội bộ bảo trì ban ngày' },
            { key: 'C', text: 'Tiết kiệm pin dự phòng' },
            { key: 'D', text: 'Chờ đội phần cứng bàn giao' },
          ],
          correct_option: 'A',
          explanation: 'Alex nói tránh nắng trưa làm lệch dữ liệu gốc (baseline).',
        },
        {
          question_id: 'lq2',
          prompt: 'Tech Lead yêu cầu kiểm tra yếu tố nào trước khi chốt khảo sát?',
          options: [
            { key: 'A', text: 'Độ phủ Wi-Fi tầng ba' },
            { key: 'B', text: 'Ảnh hưởng nhiệt độ tới độ trôi pin cảm biến' },
            { key: 'C', text: 'Thời lượng ghi hình' },
            { key: 'D', text: 'Dung lượng bộ nhớ tạm' },
          ],
          correct_option: 'B',
          explanation: 'Maya nhắc kiểm tra temperature drift impact on sensor battery.',
        },
      ],
    },
    version: 2,
    created_at: '2026-10-24T08:00:00Z',
    attempts: [
      {
        id: '00000000-0000-4000-8000-000000000911',
        attempt_number: 1,
        status: 'succeeded',
        submission_payload: {
          answers: [
            { question_id: 'lq1', selected_option: 'A' },
            { question_id: 'lq2', selected_option: 'B' },
          ],
        },
        ai_feedback_payload: {
          kind: 'listening_feedback',
          correct_count: 2,
          total_questions: 2,
          score_percent: 100,
          rubric_score: 4,
          unit_label: 'điểm',
          scale_min: 0,
          scale_max: 4,
          audio_script: null,
          question_results: [
            {
              question_id: 'lq1',
              selected_option: 'A',
              is_correct: true,
              explanation: 'Chính xác theo lượt thoại 2.',
              correct_option: 'A',
            },
            {
              question_id: 'lq2',
              selected_option: 'B',
              is_correct: true,
              explanation: 'Chính xác theo lượt thoại 3.',
              correct_option: 'B',
            },
          ],
          summary: 'Nghe nắm ý chính và chi tiết kỹ thuật chính xác.',
          delta_from_previous: null,
        },
        error_code: null,
        created_at: '2026-10-24T08:05:00Z',
        updated_at: '2026-10-24T08:05:00Z',
      },
    ],
  };

  const speakingSession = {
    id: speakingId,
    enrollment_id: enrollmentId,
    skill: 'speaking',
    mode: 'error_drill',
    difficulty_band: 'core',
    writing_task_type: null,
    speaking_part_kind: 'part2_cue_card',
    topic_title: 'Speaking Part 2 · Phỏng vấn IT',
    status: 'in_progress',
    resolved_rubric: practiceRubric,
    prompt_payload: {
      skill: 'speaking',
      topic_title: 'Speaking Part 2 · Phỏng vấn IT',
      difficulty_band: 'core',
      part_kind: 'part2_cue_card',
      prompt_title: 'Đề bài nói 2 phút (SPK-A2-004)',
      prompt_text:
        'Describe your daily workflow in a software team and one recent issue you helped solve.',
      cue_points: [
        'Đầu việc hằng ngày (stand-up, code review, kiểm thử)',
        'Một sự cố gần đây và cách phối hợp xử lý',
        'Kết quả cải thiện cho nhóm',
      ],
      follow_up_questions: [
        'How does asynchronous communication help distributed engineering teams?',
      ],
      prep_seconds: 60,
      speaking_seconds: 120,
      model_outline: ['Context -> Daily stand-up -> Incident root cause -> Result'],
    },
    version: 2,
    created_at: '2026-10-24T08:10:00Z',
    attempts: [
      {
        id: '00000000-0000-4000-8000-000000000912',
        attempt_number: 1,
        status: 'succeeded',
        transcript_text:
          'Every morning our team joins a quick call. My senior He go to staging early. Last week I am agree with switching to notes.',
        submission_payload: {
          transcript_text:
            'Every morning our team joins a quick call. My senior He go to staging early. Last week I am agree with switching to notes.',
          input_modality: 'typed_fallback',
          duration_seconds: 46,
          original_char_count: 118,
          truncated: false,
        },
        ai_feedback_payload: {
          kind: 'speaking_feedback',
          rubric_version: 'internal-v1',
          part_kind: 'part2_cue_card',
          grading_mode: 'ai_partial_rubric',
          input_modality: 'typed_fallback',
          pronunciation_evaluated: false,
          pronunciation_disclaimer: 'Chế độ văn bản chưa chấm tiêu chí Phát âm.',
          transcribed_text:
            'Every morning our team joins a quick call. My senior He go to staging early. Last week I am agree with switching to notes.',
          criteria_evaluated: ['fluency', 'vocabulary', 'grammar'],
          criteria_omitted: ['pronunciation'],
          overall_score: 2.5,
          score_percent: 63,
          unit_label: 'điểm',
          scale_min: 0,
          scale_max: 4,
          criterion_scores: [
            {
              criterion_code: 'fluency',
              title: 'Độ trôi chảy',
              score: 2.5,
              rationale: 'Trình bày đúng trình tự công việc.',
              evidence_quote: 'Every morning our team joins a quick call.',
            },
            {
              criterion_code: 'vocabulary',
              title: 'Từ vựng',
              score: 3.0,
              rationale: 'Dùng từ ngữ chuyên ngành rõ.',
              evidence_quote: 'staging early',
            },
            {
              criterion_code: 'grammar',
              title: 'Ngữ pháp',
              score: 2.0,
              rationale: 'Cần sửa chia động từ và bỏ be trước agree.',
              evidence_quote: 'I am agree with switching to notes',
            },
          ],
          strengths: ['Ý rõ ràng theo gợi ý cue card'],
          errors: [
            {
              category: 'grammar',
              quote: 'I am agree',
              correction: 'I agree',
              explanation: 'Động từ agree không đi kèm to be ở hiện tại đơn.',
            },
            {
              category: 'grammar',
              quote: 'He go',
              correction: 'He goes',
              explanation: 'Chủ ngữ ngôi thứ ba số ít thêm -es.',
            },
          ],
          next_steps: ['Thu lại lượt 2 sau khi sửa lỗi I agree và He goes'],
          overall_comment: 'Cần sửa 2 lỗi thì hiện tại đơn trước buổi học tối nay.',
          previous_score: null,
          delta_from_previous: null,
        },
        error_code: null,
        created_at: '2026-10-24T08:15:00Z',
        updated_at: '2026-10-24T08:15:00Z',
      },
    ],
  };

  const readingSession = {
    id: readingId,
    enrollment_id: enrollmentId,
    skill: 'reading',
    mode: 'skill_practice',
    difficulty_band: 'core',
    writing_task_type: null,
    speaking_part_kind: null,
    topic_title: 'Asynchronous Handoffs in Engineering Teams',
    status: 'in_progress',
    resolved_rubric: practiceRubric,
    prompt_payload: {
      skill: 'reading',
      topic_title: 'Asynchronous Handoffs in Engineering Teams',
      difficulty_band: 'core',
      instructions: 'Đọc đoạn văn, soi dẫn chứng và trả lời các câu hỏi.',
      passage_title: 'Asynchronous Handoffs in Engineering Teams',
      passage_text:
        'Software teams across time zones often lose focus hours to unnecessary status meetings. Switching to an asynchronous handoff lets developers document progress before logging off. Replacing morning check-ins with structured written notes cuts context switching by nearly forty percent across mid-size squads.\n\nHigh-performing squads keep a searchable written decision log linked to pull requests, cutting onboarding friction. Still, written workflows fail when updates omit concrete blockers or next owners.',
      questions: [
        {
          question_id: 'rq1',
          prompt: 'Ghi chú có cấu trúc giúp giảm hiện tượng nào gần 40%?',
          options: [
            { key: 'A', text: 'Gián đoạn chuyển ngữ cảnh (context switching)' },
            { key: 'B', text: 'Toàn bộ số buổi kiểm thử' },
            { key: 'C', text: 'Chi phí thuê máy chủ' },
            { key: 'D', text: 'Thời gian triển khai hạ tầng' },
          ],
          correct_option: 'A',
          explanation:
            'Replacing morning check-ins with structured written notes cuts context switching.',
        },
        {
          question_id: 'rq2',
          prompt: 'Đúng hay Sai: Quy trình viết hiệu quả ngay cả khi thiếu người xử lý tiếp theo.',
          options: [
            { key: 'A', text: 'Đúng' },
            { key: 'B', text: 'Sai, thất bại nếu thiếu blocker và người phụ trách' },
            { key: 'C', text: 'Chỉ áp dụng cho đội nhỏ' },
            { key: 'D', text: 'Không đề cập trong bài' },
          ],
          correct_option: 'B',
          explanation: 'Written workflows fail when updates omit concrete blockers or next owners.',
        },
      ],
    },
    version: 2,
    created_at: '2026-10-24T08:20:00Z',
    attempts: [
      {
        id: '00000000-0000-4000-8000-000000000913',
        attempt_number: 1,
        status: 'succeeded',
        submission_payload: {
          answers: [
            { question_id: 'rq1', selected_option: 'A' },
            { question_id: 'rq2', selected_option: 'B' },
          ],
        },
        ai_feedback_payload: {
          kind: 'reading_feedback',
          correct_count: 2,
          total_questions: 2,
          score_percent: 100,
          rubric_score: 3.8,
          unit_label: 'điểm',
          scale_min: 0,
          scale_max: 4,
          question_results: [
            {
              question_id: 'rq1',
              selected_option: 'A',
              is_correct: true,
              explanation:
                'Replacing morning check-ins cuts context switching by nearly forty percent.',
              correct_option: 'A',
            },
            {
              question_id: 'rq2',
              selected_option: 'B',
              is_correct: true,
              explanation:
                'Written workflows fail when updates omit concrete blockers or next owners.',
              correct_option: 'B',
            },
          ],
          summary: 'Nắm chắc dẫn chứng cả 2 đoạn văn.',
          delta_from_previous: null,
        },
        error_code: null,
        created_at: '2026-10-24T08:25:00Z',
        updated_at: '2026-10-24T08:25:00Z',
      },
    ],
  };

  const writingSession = {
    id: writingId,
    enrollment_id: enrollmentId,
    skill: 'writing',
    mode: 'error_drill',
    difficulty_band: 'core',
    writing_task_type: 'general_writing',
    speaking_part_kind: null,
    topic_title: 'Email gửi Tech Lead',
    status: 'in_progress',
    resolved_rubric: practiceRubric,
    prompt_payload: {
      skill: 'writing',
      topic_title: 'Email gửi Tech Lead',
      difficulty_band: 'core',
      writing_task_type: 'general_writing',
      prompt_title: 'Email gửi Tech Lead',
      prompt_text:
        'Write an email proposing async stand-up notes before 9:00 AM with concrete sprint benefits.',
      chart_notes: null,
      checklist_hints: ['Mục đích email', 'Ví dụ cụ thể', 'Xử lý việc gấp'],
      target_word_range: { min: 60, max: 180 },
    },
    version: 2,
    created_at: '2026-10-24T08:30:00Z',
    attempts: [
      {
        id: '00000000-0000-4000-8000-000000000914',
        attempt_number: 1,
        status: 'succeeded',
        submission_payload: {
          essay_text:
            'Hi Minh, I agree that morning calls break concentration when complex backend tasks start. Many junior members are interested on IT architecture discussions, and this change will be very good for weekly delivery. Best regards, Minh Anh',
          original_char_count: 230,
          truncated: false,
        },
        ai_feedback_payload: {
          kind: 'writing_feedback',
          rubric_version: 'internal-v1',
          writing_task_type: 'general_writing',
          overall_score: 3.3,
          score_percent: 83,
          unit_label: 'điểm',
          scale_min: 0,
          scale_max: 4,
          criterion_scores: [
            {
              criterion_code: 'task_response',
              title: 'Đủ ý đề bài',
              score: 3.5,
              rationale: 'Nêu rõ lý do đổi stand-up và ví dụ nhóm.',
              evidence_quote: 'morning calls break concentration',
            },
            {
              criterion_code: 'coherence',
              title: 'Bố cục mạch lạc',
              score: 3.5,
              rationale: 'Mở đầu và kết thư đúng chuẩn email công việc.',
              evidence_quote: 'Hi Minh, ... Best regards, Minh Anh',
            },
            {
              criterion_code: 'lexical',
              title: 'Từ vựng công việc',
              score: 2.5,
              rationale: 'Cụm very good hơi chung chung cho văn phong email.',
              evidence_quote: 'very good for weekly delivery',
            },
            {
              criterion_code: 'grammar',
              title: 'Ngữ pháp chính xác',
              score: 3.5,
              rationale: 'Cần sửa giới từ sau interested.',
              evidence_quote: 'interested on IT architecture',
            },
          ],
          strengths: ['Giữ đúng văn phong email đề xuất chuyên nghiệp'],
          errors: [
            {
              category: 'grammar',
              quote: 'interested on IT architecture',
              correction: 'interested in IT architecture',
              explanation: 'Giới từ chuẩn đi kèm interested là in.',
            },
            {
              category: 'vocabulary',
              quote: 'very good for weekly delivery',
              correction: 'highly practical for predictable delivery',
              explanation: 'Từ vựng trang trọng và cụ thể hơn cho email kỹ thuật.',
            },
          ],
          next_steps: ['Bấm Sửa ngay và rà soát lại độ dài email'],
          overall_comment: 'Bố cục tốt, chỉ cần sửa 2 cụm từ để nâng band.',
          previous_score: null,
          delta_from_previous: null,
        },
        error_code: null,
        created_at: '2026-10-24T08:35:00Z',
        updated_at: '2026-10-24T08:35:00Z',
      },
    ],
  };

  const sessionMap = new Map<string, unknown>([
    [listeningId, listeningSession],
    [speakingId, speakingSession],
    [readingId, readingSession],
    [writingId, writingSession],
  ]);

  await page.route('**/api/v1/**', async (route) => {
    const reqUrl = new URL(route.request().url());
    const path = reqUrl.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: sampleEnrollment });
    if (path === '/students/' + studentId) return route.fulfill({ json: users.student });
    if (path === `/enrollments/${enrollmentId}/ai-consent`)
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          allowed: true,
          can_update: true,
          version: 1,
          updated_at: '2026-10-24T08:00:00Z',
        },
      });
    if (path === '/ai-practice/recommendations')
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          practice_access: 'full',
          ai_enabled: true,
          execution_mode: 'live',
          daily_used: 3,
          daily_limit: 10,
          audio_mode: 'browser_only',
          supported_audio_mimes: ['audio/wav', 'audio/webm'],
          resolved_rubric: practiceRubric,
          due_review_count: 2,
          mastered_review_count: 4,
          weakest_skills: [
            {
              skill: 'writing',
              latest_score: 2.9,
              scale_max: 4,
              unit_label: 'điểm',
              rationale: 'Tinh chỉnh collocation email kỹ thuật.',
            },
          ],
          active_goals: [],
          recent_errors: [],
          recent_takeaways: [],
          recommendations: [
            {
              recommendation_id: 'rec-fleet-speak',
              skill: 'speaking',
              mode: 'error_drill',
              difficulty_band: 'core',
              writing_task_type: null,
              speaking_part_kind: 'part2_cue_card',
              focus_goal_id: null,
              source_lesson_error_id: null,
              source_takeaway_id: null,
              topic_title: 'Ưu tiên sửa lỗi nói trước 19:00',
              rationale: 'Chèn 1 lượt thu âm 2 phút sửa lỗi thì hiện tại đơn trước giờ học.',
              runnable: true,
            },
          ],
        },
      });
    if (path === '/ai-practice/sessions')
      return route.fulfill({
        json: {
          items: [listeningSession, speakingSession, readingSession, writingSession],
          next_cursor: null,
        },
      });
    const detailPrefix = '/ai-practice/sessions/';
    if (path.startsWith(detailPrefix)) {
      const sid = path.slice(detailPrefix.length);
      if (sessionMap.has(sid)) {
        return route.fulfill({ json: sessionMap.get(sid) });
      }
    }
    if (path === '/ai-practice/review-cards')
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          summary: {
            due_count: 2,
            mastered_count: 4,
            box_counts: { box_1: 1, box_2: 1, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  const assertCanvasLayoutAndTouchTargets = async (label: string) => {
    const metrics = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const overflow = document.documentElement.scrollWidth > vw;
      const smallControls = Array.from(
        document.querySelectorAll(
          '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 32));
      return { overflow, smallControls };
    });
    expect(metrics.overflow, `overflow on ${label}`).toBe(false);
    expect(metrics.smallControls, `sub-44px controls on ${label}`).toEqual([]);
  };

  // 1. Listening Canvas (Nghe)
  await page.goto(`/student/tu-luyen?ho-so=${enrollmentId}&ky-nang=listening&phien=${listeningId}`);
  const listeningWs = page.getByTestId('practice-listening-workspace');
  await expect(listeningWs).toBeVisible();
  await expect(
    listeningWs.getByRole('button', { name: 'Tua tới 5 giây', exact: true }),
  ).toBeVisible();
  await expect(listeningWs.getByRole('button', { name: 'Transcript', exact: true })).toBeVisible();
  await expect(listeningWs).toContainText('Đúng 2/2 câu');
  await assertCanvasLayoutAndTouchTargets('listening-1440');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: resolve(folder, 'student-practice-listening-1440.png') });

  // 2. Speaking Canvas (Noi)
  await page.goto(`/student/tu-luyen?ho-so=${enrollmentId}&ky-nang=speaking&phien=${speakingId}`);
  const speakingWs = page.getByTestId('practice-speaking-workspace');
  await expect(speakingWs).toBeVisible();
  await expect(speakingWs).toContainText('Buồng thu bài nói');
  await expect(speakingWs).toContainText('I am agree');
  await assertCanvasLayoutAndTouchTargets('speaking-1440');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: resolve(folder, 'student-practice-speaking-1440.png') });

  // 3. Reading Canvas (Doc)
  await page.goto(`/student/tu-luyen?ho-so=${enrollmentId}&ky-nang=reading&phien=${readingId}`);
  const readingWs = page.getByTestId('practice-reading-workspace');
  await expect(readingWs).toBeVisible();
  await readingWs.getByRole('button', { name: 'Soi dẫn chứng', exact: true }).first().click();
  await expect(readingWs.locator('mark.learner-evidence-span')).toBeVisible();
  await assertCanvasLayoutAndTouchTargets('reading-1440');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: resolve(folder, 'student-practice-reading-1440.png') });

  // 4. Writing Canvas (Viet): test Sua ngay -> mint toast + Soi loi green fix
  await page.goto(`/student/tu-luyen?ho-so=${enrollmentId}&ky-nang=writing&phien=${writingId}`);
  const writingWs = page.getByTestId('practice-writing-workspace');
  await expect(writingWs).toBeVisible();
  await expect(writingWs).toContainText('Điểm ước tính AI');
  await writingWs.getByRole('button', { name: 'Sửa ngay', exact: true }).first().click();
  await expect(writingWs.locator('.fleet-mint-toast')).toContainText(
    'Đã áp dụng "interested in IT architecture" vào bài viết.',
  );
  await expect(writingWs.locator('.learner-ok-span')).toContainText(
    'interested in IT architecture',
  );
  await assertCanvasLayoutAndTouchTargets('writing-1440');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: resolve(folder, 'student-practice-writing-1440.png') });
});

test('Learner Fleet Ctrl+K palette, 3-mode theme, contextual AI coach, dictation fallback, and opt-in guided tour', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 'student');
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, '');
    if (path === '/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          practice_access: 'full',
          ai_enabled: true,
          execution_mode: 'live',
          daily_used: 2,
          daily_limit: 10,
          audio_mode: 'browser_only',
          resolved_rubric: {
            version: 'internal-v1',
            title: 'Thang năng lực FluentDuo 100 điểm',
            scale_min: 0,
            scale_max: 100,
            scale_step: 1,
            unit_label: 'điểm',
            aggregation_rule: 'direct_skill',
            review_status: 'approved',
            active: true,
            criteria: [],
          },
          due_review_count: 3,
          mastered_review_count: 4,
          weakest_skills: [{ skill: 'writing', average_score: 71 }],
          active_goals: [],
          recent_errors: [],
          recent_takeaways: [],
          recommendations: [
            {
              skill: 'speaking',
              topic_title: 'Phỏng vấn IT 2 phút',
              rationale: 'Chèn thêm 1 lượt thu âm 2 phút trước buổi học 19:00.',
            },
          ],
        },
      });
    }
    await route.fallback();
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');

  // Guided Tour MUST remain closed by default on first visit
  await expect(page.getByTestId('learner-guided-tour')).toHaveCount(0);

  // Ctrl+K opens Command Palette with Cần chú ý ngay section and full enrolled search coverage
  await page.keyboard.press('Control+k');
  const palette = page.getByTestId('learner-command-palette');
  await expect(palette).toBeVisible();
  await expect(palette.getByText('Cần chú ý ngay', { exact: true })).toBeVisible();
  const paletteInput = palette.locator('#learner-quick-search-input');
  for (const [term, expectedHref] of [
    ['Kanban', /\/student\/bang-hoc/],
    ['Nghe', /\/student\/tu-luyen/],
    ['Đề thi', /\/student\/de-thi/],
    ['Năng lực', /\/student\/nang-luc/],
  ] as const) {
    await paletteInput.fill(term);
    await expect(
      palette
        .locator('a[href^="/student/"]')
        .filter({ hasText: /Kanban|Nghe|Đề|Năng lực/i })
        .first(),
    ).toHaveAttribute('href', expectedHref);
  }
  await paletteInput.fill('');
  await page.screenshot({ path: resolve(folder, 'student-command-palette-1440.png') });
  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);

  // Open floating Gia sư AI popup; typing Ctrl+K inside composer input must NOT hijack focus
  await page.getByTestId('learner-ai-fab').click();
  const coachInput = page.locator('#learner-fleet-coach-input');
  await coachInput.fill('Ôn FSRS hôm nay thế nào?');
  await coachInput.press('Control+k');
  await expect(page.getByTestId('learner-command-palette')).toHaveCount(0);
  await expect(coachInput).toHaveValue('Ôn FSRS hôm nay thế nào?');

  // Submitting inline sends real POST /api/v1/ai-practice/coach-ask and renders server answer
  const coachRequests: Array<{
    enrollment_id?: string;
    question?: string;
    route_context?: string;
  }> = [];
  let failNextCoachConsent = false;
  await page.route('**/api/v1/ai-practice/coach-ask', async (route) => {
    const payload = route.request().postDataJSON() as {
      enrollment_id?: string;
      question?: string;
      route_context?: string;
    };
    coachRequests.push(payload);
    if (failNextCoachConsent) {
      return route.fulfill({
        status: 409,
        json: {
          code: 'AI_CONSENT_REQUIRED',
          message: 'AI consent disabled for enrollment.',
        },
      });
    }
    return route.fallback();
  });

  await coachInput.press('Enter');
  const liveReplies = page.getByTestId('learner-coach-live-replies');
  await expect(liveReplies).toBeVisible();
  await expect(liveReplies).toContainText('Phản hồi trực tiếp từ máy chủ AI');
  await expect(liveReplies.getByRole('link', { name: 'Áp dụng' }).first()).toHaveAttribute(
    'href',
    /\/student\/on-tap/,
  );
  expect(coachRequests[0]).toEqual({
    enrollment_id: enrollmentId,
    question: 'Ôn FSRS hôm nay thế nào?',
    route_context: 'dashboard',
  });

  // Closing/reopening Alex and SPA-navigating /student -> /student/lich-hoc -> /student preserves draft & replies without refetching coach threads
  let coachThreadsRequestsDuringToggleAndNav = 0;
  let alexRecsRequestsBeforeReturnToToday = 0;
  let returnedToToday = false;
  const onCoachNavRequest = (req: { url: () => string }) => {
    const reqUrl = req.url();
    if (reqUrl.includes('/api/v1/ai-practice/coach/threads')) {
      coachThreadsRequestsDuringToggleAndNav += 1;
    }
    if (!returnedToToday && reqUrl.includes('/api/v1/ai-practice/recommendations')) {
      alexRecsRequestsBeforeReturnToToday += 1;
    }
  };
  page.on('request', onCoachNavRequest);
  try {
    await coachInput.fill('Nháp giữ nguyên khi đổi màn hình');
    await page.getByTestId('learner-ai-close').click();
    await expect(page.getByRole('region', { name: 'Trợ lý học tập' })).toHaveCount(0);
    await page.getByTestId('learner-ai-fab').click();
    await expect(coachInput).toHaveValue('Nháp giữ nguyên khi đổi màn hình');
    await expect(liveReplies).toContainText('Phản hồi trực tiếp từ máy chủ AI');

    await page
      .locator('.learner-fleet-rail nav.nav-dock')
      .getByRole('link', { name: 'Lịch học 1-1', exact: true })
      .click();
    await expect(page).toHaveURL(/\/student\/lich-hoc/);
    await expect(coachInput).toHaveValue('Nháp giữ nguyên khi đổi màn hình');
    await expect(liveReplies).toContainText('Phản hồi trực tiếp từ máy chủ AI');
    expect(alexRecsRequestsBeforeReturnToToday).toBe(0);

    returnedToToday = true;
    await page
      .locator('.learner-fleet-rail nav.nav-dock')
      .getByRole('link', { name: 'Hôm nay', exact: true })
      .click();
    await expect(page).toHaveURL(/\/student$/);
    await expect(coachInput).toHaveValue('Nháp giữ nguyên khi đổi màn hình');
    await expect(liveReplies).toContainText('Phản hồi trực tiếp từ máy chủ AI');
    expect(coachThreadsRequestsDuringToggleAndNav).toBe(0);
  } finally {
    page.off('request', onCoachNavRequest);
  }
  await coachInput.fill('');

  // Server AI_CONSENT_REQUIRED shows honest error UI without fabricating client reply
  failNextCoachConsent = true;
  await coachInput.fill('Kiểm tra khi tắt đồng thuận AI');
  await coachInput.press('Enter');
  const coachError = page.getByTestId('learner-coach-error');
  await expect(coachError).toBeVisible();
  await expect(coachError.getByRole('link', { name: 'Mở Quyền riêng tư AI' })).toHaveAttribute(
    'href',
    /\/student\/ho-so/,
  );
  failNextCoachConsent = false;

  // Dictation fallback when SpeechRecognition is unavailable
  await page.evaluate(() => {
    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
    delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
  });
  await page.getByTestId('learner-coach-mic-btn').click();
  await expect(page.getByTestId('learner-coach-mic-fallback')).toBeVisible();
  await page.screenshot({ path: resolve(folder, 'student-coach-live-1440.png') });

  // 3-mode theme selector inside AccountDropdown + AA contrast in dark mode
  await page.getByRole('button', { name: /Tài khoản Nguyễn Minh Anh/ }).click();
  await page.getByTestId('learner-theme-mode-dark').click();
  await expect(page.locator('html')).toHaveAttribute('data-learner-theme', 'dark');
  expect(
    await contrastRatio(page.locator('.learner-fleet-rail nav.nav-dock a[aria-current="page"]')),
  ).toBeGreaterThanOrEqual(4.5);
  await page.getByTestId('learner-theme-mode-system').click();
  await page.getByTestId('learner-theme-mode-light').click();
  await expect(page.locator('html')).toHaveAttribute('data-learner-theme', 'light');
  await page.keyboard.press('Escape');

  // Opt-in Spotlight Guided Tour (4 steps + localStorage persistence)
  await page.getByTestId('learner-tour-trigger').click();
  const tourDialog = page.getByTestId('learner-guided-tour');
  await expect(tourDialog).toBeVisible();
  await page.screenshot({ path: resolve(folder, 'student-tour-1440.png') });
  await page.getByTestId('learner-tour-next').click();
  await page.getByTestId('learner-tour-next').click();
  await page.getByTestId('learner-tour-next').click();
  await page.getByTestId('learner-tour-finish').click();
  await expect(tourDialog).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('fluentduo:learner-tour-seen'))).toBe('1');

  await page.route('**/api/v1/enrollments/' + enrollmentId + '/learning-plans*', async (route) => {
    return route.fulfill({
      json: {
        items: [
          {
            id: '00000000-0000-4000-8000-000000000301',
            enrollment_id: enrollmentId,
            revision: 2,
            status: 'published',
            goal: 'Lộ trình chưa đặt target_score số cụ thể',
            version: 2,
            items: [
              {
                id: '00000000-0000-4000-8000-000000000302',
                skill: 'speaking',
                objective: 'Củng cố phản xạ giao tiếp',
                target_score: null,
                target_date: null,
                stage_status: 'in_progress',
              },
            ],
          },
        ],
        next_cursor: null,
      },
    });
  });
  await page.goto('/student/lo-trinh');
  const defaultCoach = page.getByRole('region', { name: 'Trợ lý học tập' });
  await expect(defaultCoach).toBeVisible();
  await defaultCoach.getByRole('tab', { name: /Gợi ý/ }).click();
  await expect(defaultCoach.getByRole('link', { name: 'Mở Sổ từ' })).toHaveAttribute(
    'href',
    /\/student\/on-tap/,
  );

  // Dashboard without target_score must NEVER fabricate "Mốc 75/100"
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');
  await expect(page.locator('body')).not.toContainText('Mốc 75');
});

test('Learner Dashboard Throughput, Insights Sankey, and Tracker toggles pass responsive and WCAG checks', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 'student');
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, '');
    if (path === '/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          practice_access: 'full',
          ai_enabled: true,
          execution_mode: 'live',
          daily_used: 3,
          daily_limit: 10,
          audio_mode: 'browser_only',
          resolved_rubric: {
            version: 'internal-v1',
            title: 'Thang năng lực FluentDuo 100 điểm',
            scale_min: 0,
            scale_max: 100,
            scale_step: 1,
            unit_label: 'điểm',
            aggregation_rule: 'direct_skill',
            review_status: 'approved',
            active: true,
            criteria: [],
          },
          due_review_count: 4,
          mastered_review_count: 5,
          weakest_skills: [{ skill: 'writing', average_score: 71 }],
          active_goals: [],
          recent_errors: [],
          recent_takeaways: [],
          recommendations: [],
        },
      });
    }
    await route.fallback();
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');

  // Tracker agenda + expand toggles
  await page.getByTestId('tracker-mode-agenda').click();
  await expect(page.getByTestId('tracker-agenda-view')).toBeVisible();
  await page.getByTestId('tracker-expand-btn').click();
  await expect(page.getByTestId('tracker-expand-btn')).toHaveAttribute('aria-expanded', 'true');
  await page.getByTestId('tracker-mode-list').click();

  // Switch Tổng quan -> Nhịp độ -> Phân tích
  await page.getByTestId('dashboard-view-throughput').click();
  await expect(page.getByTestId('learner-dashboard-throughput')).toBeVisible();

  await page.getByTestId('dashboard-view-insights').click();
  const insights = page.getByTestId('learner-dashboard-insights');
  await expect(insights).toBeVisible();
  await expect(insights.getByTestId('learner-sankey-detail')).toBeVisible();
  await page.screenshot({ path: resolve(folder, 'student-dashboard-insights-1440.png') });

  // Verify zero overflow & 44px touch targets on 5 viewports in Insights view
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(
      () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    );
    const metrics = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const overflow = document.documentElement.scrollWidth > vw;
      const badControls = Array.from(
        document.querySelectorAll(
          '[data-testid^="dashboard-view-"], [data-testid="learner-dashboard-insights"] button, [data-testid="learner-dashboard-insights"] a[href]',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
        })
        .map((el) => (el.textContent || '').trim());
      return { overflow, badControls };
    });
    expect(metrics.overflow, `dashboard insights overflow at ${width}px`).toBe(false);
    expect(metrics.badControls, `dashboard insights sub-44px at ${width}px`).toEqual([]);
  }
});

test('Learner Detail Headers, Fleet Notifications, and Fleet Settings pass responsive and WCAG checks', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 'student');

  const secondAssignmentId = '00000000-0000-4000-8000-000000000109';
  const secondLessonId = '00000000-0000-4000-8000-000000000110';
  const primaryAssignment = {
    id: assignmentId,
    enrollment_id: enrollmentId,
    title: 'IELTS Writing Task 2 — Remote Work',
    instructions: 'Viết bài luận 250 từ phân tích ưu nhược điểm làm việc từ xa.',
    due_at: '2026-10-27T11:00:00Z',
    action_due_at: '2026-10-27T11:00:00Z',
    submission_state: 'not_submitted',
    focus_skill: 'writing',
    created_at: '2026-10-22T00:00:00Z',
  };
  const siblingAssignment = {
    ...primaryAssignment,
    id: secondAssignmentId,
    title: 'Speaking Part 3 — Team Handoffs',
    focus_skill: 'speaking',
  };
  const secondLesson = {
    ...sampleLesson,
    id: secondLessonId,
    starts_at: '2026-10-29T12:00:00Z',
    ends_at: '2026-10-29T13:00:00Z',
  };

  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, '');
    if (path === '/assignments') {
      return route.fulfill({
        json: { items: [primaryAssignment, siblingAssignment], next_cursor: null },
      });
    }
    if (path === `/assignments/${assignmentId}`) {
      return route.fulfill({ json: primaryAssignment });
    }
    if (path === `/assignments/${secondAssignmentId}`) {
      return route.fulfill({ json: siblingAssignment });
    }
    if (path === '/lessons') {
      return route.fulfill({ json: { items: [sampleLesson, secondLesson], next_cursor: null } });
    }
    if (path === `/lessons/${lessonId}`) {
      return route.fulfill({ json: sampleLesson });
    }
    if (path === `/lessons/${secondLessonId}`) {
      return route.fulfill({ json: secondLesson });
    }
    if (path === '/notifications') {
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000501',
              user_id: studentId,
              event_type: 'lesson_cancelled',
              title: 'Buổi học tối nay vừa đổi giờ',
              body: 'Giáo viên đã cập nhật lịch học sang 20:00 để phù hợp múi giờ.',
              status: 'delivered',
              due_at: '2026-10-25T10:00:00Z',
              delivered_at: '2026-10-25T10:01:00Z',
              read_at: null,
              lesson_id: lessonId,
            },
            {
              id: '00000000-0000-4000-8000-000000000502',
              user_id: studentId,
              event_type: 'lesson_reminder',
              title: 'Sắp đến giờ học 1-1',
              body: 'Chuẩn bị trước 5 phút trước khi vào lớp cùng cô Thu Lan.',
              status: 'delivered',
              due_at: '2026-10-26T12:30:00Z',
              delivered_at: '2026-10-26T12:30:00Z',
              read_at: null,
              lesson_id: lessonId,
            },
            {
              id: '00000000-0000-4000-8000-000000000503',
              user_id: studentId,
              event_type: 'plan_published',
              title: 'Cập nhật lộ trình học tập',
              body: 'Giáo viên đã thêm mục tiêu luyện Nói Part 3 mới.',
              status: 'read',
              due_at: '2026-10-20T09:00:00Z',
              delivered_at: '2026-10-20T09:00:00Z',
              read_at: '2026-10-20T09:15:00Z',
              lesson_id: null,
            },
          ],
          next_cursor: null,
        },
      });
    }
    await route.fallback();
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });

  // 1. Assignment Detail Header
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/bai-tap/${assignmentId}`);
  const asgHeader = page.getByTestId('learner-detail-header');
  await expect(asgHeader).toBeVisible();
  await expect(asgHeader.getByTestId('learner-detail-switcher')).toBeVisible();
  await page.screenshot({ path: resolve(folder, 'student-assignment-detail-1440.png') });
  await asgHeader.getByTestId('detail-pill-tab-task').click();
  await expect(page.getByText('Yêu cầu bài tập', { exact: true })).toBeVisible();

  // 2. Lesson Detail Header
  await page.goto(`/student/lich-hoc/${lessonId}`);
  const lessonHeader = page.getByTestId('learner-detail-header');
  await expect(lessonHeader).toBeVisible();
  await expect(lessonHeader.getByTestId('learner-detail-switcher')).toBeVisible();
  await page.screenshot({ path: resolve(folder, 'student-lesson-detail-1440.png') });

  // 3. Notifications / Alerts
  await page.goto('/student/thong-bao');
  await expect(page.getByTestId('notifications-filter-all')).toBeVisible();
  await expect(page.getByTestId('notifications-filter-unread')).toContainText('Chưa đọc · 2');
  await expect(page.getByTestId('notifications-filter-read')).toContainText('Đã đọc · 1');
  await page.screenshot({ path: resolve(folder, 'student-notifications-1440.png') });
  await page.getByTestId('notifications-filter-unread').click();
  await expect(page.locator('[data-status="read"]')).toHaveCount(0);

  // 4. Settings / Ho so
  await page.goto('/student/ho-so');
  await expect(page.getByTestId('learner-settings-page')).toBeVisible();
  await expect(page.getByTestId('student-ai-consent-settings')).toBeVisible();
  const profileChangePwdLink = page
    .locator('section.student-profile')
    .getByRole('link', { name: 'Đổi mật khẩu', exact: true });
  const appearanceCard = page.getByTestId('learner-settings-appearance');
  const appearanceChangePwdLink = appearanceCard.getByRole('link', {
    name: 'Đổi mật khẩu',
    exact: true,
  });
  await expect(profileChangePwdLink).toBeVisible();
  await expect(profileChangePwdLink).toHaveAttribute('href', '/doi-mat-khau');
  await expect(appearanceChangePwdLink).toBeVisible();
  await expect(appearanceChangePwdLink).toHaveAttribute('href', '/doi-mat-khau');
  await page.screenshot({ path: resolve(folder, 'student-profile-1440.png') });
  await page.getByTestId('settings-tab-appearance').click();
  await page.getByTestId('settings-theme-mode-dark').click();
  await expect(page.locator('html')).toHaveAttribute('data-learner-theme', 'dark');
  await page.getByTestId('settings-theme-mode-light').click();
  await appearanceChangePwdLink.click();
  await expect(page).toHaveURL(/\/doi-mat-khau$/);
  const backLink = page.getByRole('link', { name: 'Quay lại', exact: true });
  await expect(backLink).toHaveAttribute('href', '/student/ho-so');
  await backLink.click();
  await expect(page).toHaveURL(/\/student\/ho-so$/);

  // Check overflow & touch targets at 320px and 1440px on /student/ho-so and /student/thong-bao
  for (const routePath of ['/student/ho-so', '/student/thong-bao']) {
    await page.goto(routePath);
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(
        () =>
          new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      const metrics = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const overflow = document.documentElement.scrollWidth > vw;
        const smallControls = Array.from(
          document.querySelectorAll(
            '[data-workspace-shell] main button, [data-workspace-shell] main a[href]',
          ),
        )
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
          })
          .map((el) => (el.textContent || el.getAttribute('aria-label') || '').trim());
        return { overflow, smallControls };
      });
      expect(metrics.overflow, `overflow on ${routePath} at ${width}px`).toBe(false);
      expect(metrics.smallControls, `sub-44px controls on ${routePath} at ${width}px`).toEqual([]);
    }
  }
});

test('Learner Aurora switches permanently to hidden fallback when runtime webglcontextlost fires', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (type === 'webgl2') {
        const attrs =
          rest[0] && typeof rest[0] === 'object' ? (rest[0] as Record<string, unknown>) : {};
        return origGetContext.call(this, type, { ...attrs, failIfMajorPerformanceCaveat: false });
      }
      return origGetContext.call(this, type, ...rest);
    } as typeof origGetContext;

    if (typeof WebGL2RenderingContext !== 'undefined') {
      const origGetParameter = WebGL2RenderingContext.prototype.getParameter;
      WebGL2RenderingContext.prototype.getParameter = function (pname: number) {
        if (pname === 0x9246 || pname === this.RENDERER) {
          return 'ANGLE (Test Hardware GPU)';
        }
        return origGetParameter.call(this, pname);
      };
    }
  });

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockApi(page, 'student');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');

  const auroraContainer = page.locator('.learner-aurora-backdrop .aurora-container');
  const auroraCanvas = page.locator('.learner-aurora-backdrop canvas.aurora-canvas');
  await expect(auroraContainer).toHaveAttribute('data-aurora-state', 'running');
  await expect(auroraCanvas).toHaveCSS('display', 'block');

  await auroraCanvas.evaluate((el) => {
    el.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  });
  await expect(auroraContainer).toHaveAttribute('data-aurora-state', 'fallback');
  await expect(auroraCanvas).toHaveCSS('display', 'none');

  // Re-renders (motion preference toggle), pointer events, and viewport resizes must keep fallback
  const accountTrigger = page.getByLabel('Tài khoản ' + users.student.display_name, {
    exact: true,
  });
  await accountTrigger.click();
  await page.getByLabel('Chuyển động giao diện').selectOption('off');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.mouse.move(400, 300);

  await expect(auroraContainer).toHaveAttribute('data-aurora-state', 'fallback');
  await expect(auroraCanvas).toHaveCSS('display', 'none');
});

test('Learner, Admin, and Teacher workspaces apply Inter typography and unified row/icon tokens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. Learner (/student): Inter font + 10px/16px row + 8px gap + 14/16 & 13/16 weight 500 + 6px icon
  await mockApi(page, 'student');
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');
  const learnerFont = await page
    .locator('[data-workspace-shell="learner"]')
    .first()
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(learnerFont).toMatch(/Inter/i);

  const fleetRow = page.locator('.fleet-row-wrap').first();
  await expect(fleetRow).toBeVisible();
  await expect(fleetRow).toHaveCSS('border-radius', '10px');
  const fleetIconBox = fleetRow.locator('.task-link span.rounded-\\[6px\\]').first();
  await expect(fleetIconBox).toHaveCSS('border-radius', '6px');
  const fleetTextCol = fleetRow.locator('.task-link .flex.min-w-0.flex-1.flex-col').first();
  const fleetTitle = fleetTextCol.locator('> span').first();
  const fleetSubtitle = fleetTextCol.locator('> span').nth(1);
  await expect(fleetTitle).toHaveCSS('font-size', '14px');
  await expect(fleetTitle).toHaveCSS('line-height', '16px');
  await expect(fleetTitle).toHaveCSS('font-weight', '500');
  await expect(fleetSubtitle).toHaveCSS('font-size', '13px');
  await expect(fleetSubtitle).toHaveCSS('line-height', '16px');
  await expect(fleetSubtitle).toHaveCSS('font-weight', '500');

  // Verify Learner Command Palette attention & quick rows
  await page.keyboard.press('Control+k');
  const learnerPalette = page.getByTestId('learner-command-palette');
  await expect(learnerPalette).toBeVisible();
  const attentionLink = learnerPalette.locator('a[href^="/student/"]').first();
  await expect(attentionLink).toBeVisible();
  await expect(attentionLink).toHaveCSS('border-radius', '10px');
  await expect(attentionLink).toHaveCSS('padding', '16px');
  const attentionIconBox = learnerPalette.locator('a span.rounded-\\[6px\\]').first();
  await expect(attentionIconBox).toHaveCSS('border-radius', '6px');
  await page.keyboard.press('Escape');

  // 2. Teacher (/teacher & /teacher/hom-nay): Inter font + 6px brand/avatar + 10px/16px hub row + 8px gap + 14/16 & 13/16
  await mockApi(page, 'teacher');
  await page.route('**/api/v1/teacher/dashboard', async (route) => {
    const sampleTeacherLesson = {
      id: '00000000-0000-4000-8000-000000000951',
      enrollment_id: '00000000-0000-4000-8000-000000000101',
      student_id: '00000000-0000-4000-8000-000000000001',
      student_name: 'Nguyễn Minh Anh',
      course_title: 'IELTS Intensive',
      starts_at: '2026-10-24T12:00:00Z',
      ends_at: '2026-10-24T13:00:00Z',
      status: 'scheduled',
      lesson_kind: 'regular',
      meeting_url: 'https://meet.example.invalid/abc',
      has_notes: false,
    };
    return route.fulfill({
      json: {
        today: '2026-10-24',
        as_of: '2026-10-24T10:00:00Z',
        counts: {
          active_students: 1,
          active_enrollments: 1,
          lessons_today: 1,
          overdue_lessons: 0,
          missing_meeting_links: 0,
          pending_grading: 0,
          awaiting_onboarding: 0,
          due_reassessments: 0,
          pending_ai_jobs: 0,
        },
        lessons_today: { count: 1, items: [sampleTeacherLesson] },
        overdue_lessons: { count: 0, items: [] },
        missing_meeting_link_lessons: { count: 0, items: [] },
        pending_grading_assignments: { count: 0, items: [] },
        awaiting_onboarding_enrollments: { count: 0, items: [] },
        due_reassessments: { count: 0, items: [] },
        pending_ai_jobs: { count: 0, items: [] },
      },
    });
  });
  await page.goto('/teacher/hom-nay');
  await expect(page.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mở lịch dạy', exact: true })).toBeVisible();
  await expect(page.locator('.load-state[role="status"]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const teacherFont = await page
    .locator('.teacher-workspace')
    .first()
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(teacherFont).toMatch(/Inter/i);
  await expect(page.locator('.teacher-brand-mark').first()).toHaveCSS('border-radius', '6px');
  const teacherRow = page.locator('.teacher-hub-row').first();
  await expect(teacherRow).toBeVisible();
  await expect(teacherRow).toHaveCSS('border-radius', '10px');
  await expect(teacherRow).toHaveCSS('padding', '16px');
  await expect(teacherRow.locator('.teacher-avatar').first()).toHaveCSS('border-radius', '6px');
  const teacherCopy = teacherRow.locator('.row-copy').first();
  await expect(teacherCopy).toHaveCSS('row-gap', '8px');
  await expect(teacherCopy.locator('strong')).toHaveCSS('font-size', '14px');
  await expect(teacherCopy.locator('strong')).toHaveCSS('line-height', '16px');
  await expect(teacherCopy.locator('strong')).toHaveCSS('font-weight', '500');
  await expect(teacherCopy.locator('span')).toHaveCSS('font-size', '13px');
  await expect(teacherCopy.locator('span')).toHaveCSS('line-height', '16px');
  await expect(teacherCopy.locator('span')).toHaveCSS('font-weight', '500');

  // 3. Admin (/admin): Inter font + 10px sidebar nav & command item + 16px command padding + 6px icon box
  await mockApi(page, 'admin');
  await page.goto('/admin');
  await waitForWorkspaceReady(page, 'admin', 'Tổng quan trung tâm');
  const adminFont = await page
    .locator('.admin-workspace')
    .first()
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(adminFont).toMatch(/Inter/i);
  const adminNavActive = page.locator('.admin-workspace a[aria-current="page"]').first();
  await expect(adminNavActive).toBeVisible();
  await expect(adminNavActive).toHaveCSS('border-radius', '10px');
  await expect(adminNavActive).toHaveCSS('font-size', '14px');
  await expect(adminNavActive).toHaveCSS('line-height', '16px');
  await expect(adminNavActive).toHaveCSS('font-weight', '500');

  await page.getByRole('button', { name: 'Tìm kiếm nhanh' }).click();
  const adminCmdItem = page.locator('[data-slot="command-item"]').first();
  await expect(adminCmdItem).toBeVisible();
  await expect(adminCmdItem).toHaveCSS('border-radius', '10px');
  await expect(adminCmdItem).toHaveCSS('padding', '16px');
  await expect(adminCmdItem.locator('span').nth(1)).toHaveCSS('font-size', '14px');
  await expect(adminCmdItem.locator('span').nth(1)).toHaveCSS('line-height', '16px');
  await expect(adminCmdItem.locator('span').nth(1)).toHaveCSS('font-weight', '500');
  await expect(adminCmdItem.locator('span').first()).toHaveCSS('border-radius', '6px');
  await page.keyboard.press('Escape');
});

test('pre-enrollment /student/de-xuat standalone shell satisfies WCAG AA contrast, 44px touch targets, and zero overflow in Light & Dark modes', async ({
  page,
}) => {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: users.student });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/enrollments') return route.fulfill({ json: { items: [], next_cursor: null } });
    if (path === '/student/first-conversation') {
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
            reason: 'Đề xuất theo kết quả đánh giá đầu vào.',
            activities: [],
          },
          version: 4,
          assessment_enabled: true,
          assessment_mode: 'full',
          assessment_satisfied: true,
          assessment_revision: 1,
          assessment_pending: false,
          assessment_consent: false,
          stage1_framework_id: '00000000-0000-4000-8000-000000000501',
        },
      });
    }
    if (path === '/student/catalog') {
      return route.fulfill({
        json: {
          trial_used: false,
          items: [
            {
              id: '00000000-0000-4000-8000-000000000502',
              code: 'TRIAL-FREE-1',
              title: 'Học thử 1-1 miễn phí',
              description: '1 buổi học thử 1-1 miễn phí cùng giáo viên.',
              cefr_from: 'A1',
              cefr_to: 'B2',
              package_units: 1,
              lesson_duration_minutes: 60,
              price_vnd: 0,
              onboarding_policy: 'flexible',
              syllabus_json: [{ title: 'Đánh giá & phản xạ 1-1', lessons_count: 1 }],
              active: true,
              version: 1,
              created_at: '2026-10-01T00:00:00Z',
              is_trial_eligible: true,
              already_enrolled: false,
              active_enrollment_id: null,
            },
            {
              id: '00000000-0000-4000-8000-000000000503',
              code: 'WORK-B1-12',
              title: 'Tiếng Anh Công Việc A2 → B1',
              description: 'Lộ trình 12 buổi 1-1 nâng phản xạ công việc.',
              cefr_from: 'A2',
              cefr_to: 'B1',
              package_units: 12,
              lesson_duration_minutes: 60,
              price_vnd: 3600000,
              onboarding_policy: 'flexible',
              syllabus_json: [{ title: 'Họp & Email', lessons_count: 6 }],
              active: true,
              version: 1,
              created_at: '2026-10-01T00:00:00Z',
              is_trial_eligible: true,
              already_enrolled: false,
              active_enrollment_id: null,
            },
          ],
        },
      });
    }
    if (path === '/student/pce/roadmap') {
      return route.fulfill({
        json: {
          framework: {
            id: '00000000-0000-4000-8000-000000000501',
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
            created_at: '2026-10-01T00:00:00Z',
            updated_at: '2026-10-01T00:00:00Z',
            validation_report: {
              passed: true,
              validated_at: '2026-10-01T00:00:00Z',
              axes: {},
              issues: [],
            },
            learner_profile: {
              entry_cefr: 'A2',
              target_cefr: 'B1',
              skill_scores: { listening: 48, reading: 32, speaking: null, writing: null },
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
                  mastery_score: 25,
                },
                {
                  node_key: 'seed:deep:part_3',
                  label: 'Part 3 · Hội thoại',
                  mastery_state: 'weak',
                  mastery_score: 30,
                },
                {
                  node_key: 'seed:deep:part_4',
                  label: 'Part 4 · Bài nói',
                  mastery_state: 'mastered',
                  mastery_score: 70,
                },
                {
                  node_key: 'seed:deep:part_5',
                  label: 'Part 5 · Ngữ pháp',
                  mastery_state: 'weak',
                  mastery_score: 20,
                },
                {
                  node_key: 'seed:deep:part_6',
                  label: 'Part 6 · Đoạn văn',
                  mastery_state: 'weak',
                  mastery_score: 35,
                },
                {
                  node_key: 'seed:deep:part_7',
                  label: 'Part 7 · Đọc hiểu',
                  mastery_state: 'weak',
                  mastery_score: 30,
                },
              ],
              strengths: ['Part 1 (67%)', 'Part 4 (70%)'],
              priority_gaps: [
                {
                  id: 'gap-5',
                  skill: 'reading',
                  topic: 'grammar',
                  label: 'Part 5 · Ngữ pháp',
                  severity: 'high',
                  score: 20,
                },
              ],
              weak_topics: ['grammar'],
              evidence_summary: 'Đánh giá đầu vào 7 phần xác định mức A2.',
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
              summary: 'Củng cố phản xạ nghe hỏi đáp và ngữ pháp công sở.',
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
                  title: 'Hoàn thành câu · Part 5',
                  target_cefr: 'B1',
                  learning_objectives: ['Ngữ pháp cốt lõi'],
                  topics: ['grammar'],
                  focus_skills: ['reading'],
                  estimated_lessons: 4,
                },
                {
                  module_index: 2,
                  title: 'Hỏi - Đáp · Part 2',
                  target_cefr: 'B1',
                  learning_objectives: ['Phản xạ nghe nhanh'],
                  topics: ['qa'],
                  focus_skills: ['listening'],
                  estimated_lessons: 4,
                },
                {
                  module_index: 3,
                  title: 'Hội thoại công sở · Part 3',
                  target_cefr: 'B1',
                  learning_objectives: ['Họp nhóm'],
                  topics: ['meetings'],
                  focus_skills: ['listening', 'speaking'],
                  estimated_lessons: 4,
                },
                {
                  module_index: 4,
                  title: 'Đọc hiểu & Email · Part 7',
                  target_cefr: 'B1',
                  learning_objectives: ['Email công việc'],
                  topics: ['email'],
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
        },
      });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({
        json: {
          items: [
            {
              id: '55555555-5555-4555-8555-555555555555',
              display_name: 'Thầy Nguyễn Minh Khôi',
              headline: 'Chuyên giao tiếp 1-1',
              bio: '4 năm kinh nghiệm giảng dạy giao tiếp.',
              specialties: 'Giao tiếp, Phát âm',
              timezone: 'Asia/Ho_Chi_Minh',
              created_at: '2026-10-01T00:00:00Z',
              upcoming_slots_count: 2,
              next_slot_at: new Date(Date.now() + 26 * 3_600_000).toISOString(),
            },
          ],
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
            availability_id: '66666666-6666-4666-8666-666666666666',
            teacher_id: '55555555-5555-4555-8555-555555555555',
            starts_at: start.toISOString(),
            ends_at: end.toISOString(),
          },
        ],
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student');
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expect(page.getByTestId('student-pre-enrollment-shell')).toBeVisible();
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByTestId('pce-student-roadmap')).toBeVisible();

  // Zero LearnerShell chrome on standalone pre-enrollment page
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveCount(0);
  await expect(page.getByTestId('learner-ai-fab')).toHaveCount(0);
  await expect(page.locator('nav[aria-label="Điều hướng chính"]')).toHaveCount(0);
  await expect(page.locator('nav.nav-dock')).toHaveCount(0);
  await expect(page.locator('.learner-folder-tabs')).toHaveCount(0);

  // Touch targets >= 44px on standalone header nav links and theme toggle
  const themeBtnBox = await page.getByTestId('learner-theme-toggle').boundingBox();
  expect(themeBtnBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(themeBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  const headerNavLinks = page.getByTestId('pre-enrollment-nav').locator('a');
  await expect(headerNavLinks).toHaveCount(2);
  for (let i = 0; i < 2; i += 1) {
    const box = await headerNavLinks.nth(i).boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  // Light mode contrast >= 4.5 on primary headings, trial card, and paid card (pure 1-screen pricing without radar)
  expect(
    await contrastRatio(page.getByTestId('trial-offer-card').locator('h2')),
  ).toBeGreaterThanOrEqual(4.5);
  expect(
    await contrastRatio(page.getByTestId('recommended-paid-package-card').locator('h3')),
  ).toBeGreaterThanOrEqual(4.5);
  expect(
    await contrastRatio(page.getByTestId('pce-student-roadmap').locator('h1')),
  ).toBeGreaterThanOrEqual(4.5);
  await expect(page.getByTestId('pce-competency-radar')).toHaveCount(0);

  // Dark mode contrast >= 4.5
  await page.getByTestId('learner-theme-toggle').click();
  await expect(page.getByTestId('student-pre-enrollment-shell')).toHaveAttribute(
    'data-learner-theme',
    'dark',
  );
  await expect(page.locator('html')).toHaveAttribute('data-learner-theme', 'dark');
  expect(
    await contrastRatio(page.getByTestId('trial-offer-card').locator('h2')),
  ).toBeGreaterThanOrEqual(4.5);
  expect(
    await contrastRatio(page.getByTestId('recommended-paid-package-card').locator('h3')),
  ).toBeGreaterThanOrEqual(4.5);
  expect(
    await contrastRatio(page.getByTestId('pce-student-roadmap').locator('h1')),
  ).toBeGreaterThanOrEqual(4.5);

  // Mobile 390px and 320px: zero horizontal overflow and >= 44px standalone header targets
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    for (let i = 0; i < 2; i += 1) {
      const box = await headerNavLinks.nth(i).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
});

test('Alex AI drawer survives enrollments-changed event, mid-stream close+navigation, dictation close, Escape focus return, and multi-enrollment switch without duplicate fetches', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const secondEnrollmentId = '00000000-0000-4000-8000-000000000199';
  const secondEnrollment = {
    ...sampleEnrollment,
    id: secondEnrollmentId,
    course_title_snapshot: 'Giao tiếp Công sở B1 → B2',
  };

  await mockApi(page, 'student');
  const recRequestsByEnrollment: Record<string, number> = {};
  const streamCtrl: { releaseDone: (() => void) | null; markStarted: (() => void) | null } = {
    releaseDone: null,
    markStarted: null,
  };
  const streamStarted = new Promise<void>((res) => {
    streamCtrl.markStarted = res;
  });

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (path === '/enrollments') {
      return route.fulfill({
        json: { items: [sampleEnrollment, secondEnrollment], next_cursor: null },
      });
    }
    if (path === `/enrollments/${secondEnrollmentId}`) {
      return route.fulfill({ json: secondEnrollment });
    }
    if (path === `/enrollments/${secondEnrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 4, reserved: 0, consumed: 2 } },
      });
    }
    if (path === `/enrollments/${secondEnrollmentId}/learning-plans`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === `/enrollments/${secondEnrollmentId}/progress`) {
      return route.fulfill({
        json: {
          rubric_version: 'internal-v1',
          baseline: null,
          latest: null,
          skills: [],
          lessons: { completed: 2, total: 6 },
        },
      });
    }
    if (path === '/ai-practice/recommendations') {
      const enrId = url.searchParams.get('enrollment_id') ?? 'unknown';
      recRequestsByEnrollment[enrId] = (recRequestsByEnrollment[enrId] ?? 0) + 1;
      const topic =
        enrId === secondEnrollmentId ? 'Thuyết trình báo cáo tuần' : 'Phỏng vấn IT 2 phút';
      return route.fulfill({
        json: {
          enrollment_id: enrId,
          practice_access: 'full',
          ai_enabled: true,
          execution_mode: 'live',
          daily_used: 1,
          daily_limit: 10,
          audio_mode: 'browser_only',
          due_review_count: 2,
          mastered_review_count: 4,
          weakest_skills: [{ skill: 'speaking', average_score: 68 }],
          active_goals: [],
          recent_errors: [],
          recent_takeaways: [],
          recommendations: [
            {
              skill: 'speaking',
              topic_title: topic,
              rationale: `Chủ đề ưu tiên cho hồ sơ ${enrId}.`,
            },
          ],
        },
      });
    }
    if (path === '/ai-practice/coach/threads') {
      const enrId = url.searchParams.get('enrollment_id') ?? '';
      return route.fulfill({
        json: {
          items: [
            {
              id: `thread-${enrId}`,
              title: enrId === secondEnrollmentId ? 'Hội thoại Công sở' : 'Hội thoại IELTS',
              message_count: 1,
              updated_at: '2026-10-24T10:00:00Z',
            },
          ],
        },
      });
    }
    if (path === '/ai-practice/coach-ask/stream' && req.method() === 'POST') {
      const payload = req.postDataJSON() as { enrollment_id: string; question: string };
      if (payload.question.includes('đang stream')) {
        streamCtrl.markStarted?.();
        await new Promise<void>((res) => {
          streamCtrl.releaseDone = res;
        });
        const sse = [
          'event: message',
          `data: ${JSON.stringify({ type: 'thought', text: 'Đang tổng hợp lộ trình' })}`,
          '',
          'event: message',
          `data: ${JSON.stringify({
            type: 'done',
            id: 'reply-midstream-1',
            thread_id: `thread-${payload.enrollment_id}`,
            question: payload.question,
            thought_summary: 'Tổng hợp lộ trình',
            answer: 'Hoàn tất trả lời khi đóng ngăn kéo và chuyển trang!',
            provider_name: 'deterministic_fixture',
            model_name: 'fluentduo-fixture-v1',
          })}`,
          '',
          '',
        ].join('\n');
        return route.fulfill({
          status: 200,
          contentType: 'text/event-stream; charset=utf-8',
          body: sse,
        });
      }
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Fallback' } });
    }
    await route.fallback();
  });

  await page.addInitScript(() => {
    const win = window as unknown as {
      __speechAbortCount?: number;
      SpeechRecognition?: unknown;
    };
    win.__speechAbortCount = 0;
    class FakeSpeechRecognition {
      lang = 'vi-VN';
      interimResults = false;
      maxAlternatives = 1;
      onresult: null | ((ev: unknown) => void) = null;
      onerror: null | ((ev: unknown) => void) = null;
      onend: null | (() => void) = null;
      start() {}
      stop() {
        win.__speechAbortCount = (win.__speechAbortCount ?? 0) + 1;
        this.onend?.();
      }
      abort() {
        win.__speechAbortCount = (win.__speechAbortCount ?? 0) + 1;
        this.onend?.();
      }
    }
    win.SpeechRecognition = FakeSpeechRecognition;
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student');
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');

  // 1. Open Alex, start voice dictation, press Escape -> stops mic AND returns focus to learner-ai-fab
  await page.getByTestId('learner-ai-fab').click();
  await page.getByTestId('learner-coach-mic-btn').click();
  await expect(page.getByTestId('learner-coach-listening')).toBeVisible();
  await page.locator('#learner-fleet-coach-input').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Trợ lý học tập' })).toHaveCount(0);
  const abortCountAfterClose = await page.evaluate(
    () => (window as unknown as { __speechAbortCount?: number }).__speechAbortCount ?? 0,
  );
  expect(abortCountAfterClose, 'closing Alex must stop active SpeechRecognition').toBeGreaterThan(
    0,
  );
  await expect(page.getByTestId('learner-ai-fab')).toBeFocused();

  // 2. Reopen Alex, trigger fluentduo:enrollments-changed on /student, then start mid-stream SSE, close Alex, navigate to /student/lich-hoc
  await page.getByTestId('learner-ai-fab').click();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('fluentduo:enrollments-changed'));
  });
  const coachInput = page.locator('#learner-fleet-coach-input');
  await coachInput.fill('Câu hỏi đang stream khi chuyển trang');
  await coachInput.press('Enter');
  await streamStarted;

  // Close Alex mid-stream and SPA-navigate to /student/lich-hoc
  await page.getByTestId('learner-ai-close').click();
  await expect(page.getByRole('region', { name: 'Trợ lý học tập' })).toHaveCount(0);
  await page
    .locator('.learner-fleet-rail nav.nav-dock')
    .getByRole('link', { name: 'Lịch học 1-1', exact: true })
    .click();
  await expect(page).toHaveURL(/\/student\/lich-hoc/);

  // Release final SSE chunk while Alex is closed on the new route, then reopen Alex
  streamCtrl.releaseDone?.();
  await page.getByTestId('learner-ai-fab').click();
  const liveReplies = page.getByTestId('learner-coach-live-replies');
  await expect(liveReplies).toContainText('Hoàn tất trả lời khi đóng ngăn kéo và chuyển trang!');

  // Verify Gợi ý tab was NOT hollowed out by fluentduo:enrollments-changed!
  await page.getByRole('tab', { name: /Gợi ý/ }).click();
  await expect(page.getByTestId('learner-ai-popup')).toContainText('Phỏng vấn IT 2 phút');
  await page.getByRole('tab', { name: 'Chat', exact: true }).click();

  // 3. Return to /student and switch to second enrollment -> clears old replies & draft, loads new threads, zero duplicate /recommendations
  await page
    .locator('.learner-fleet-rail nav.nav-dock')
    .getByRole('link', { name: 'Hôm nay', exact: true })
    .click();
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
  await coachInput.fill('Nháp thuộc hồ sơ 1');
  recRequestsByEnrollment[secondEnrollmentId] = 0;

  await page.getByLabel('Hồ sơ học').selectOption(secondEnrollmentId);
  await expect(page).toHaveURL(new RegExp(`/student\\?.*ho-so=${secondEnrollmentId}`));
  await expect(coachInput).toHaveValue('');
  await expect(liveReplies).toHaveCount(0);
  await expect(page.getByLabel('Chọn hội thoại gần đây')).toContainText('Hội thoại Công sở');
  await expect(page.getByTestId('learner-ai-popup')).toContainText('Thuyết trình báo cáo tuần');
  expect(
    recRequestsByEnrollment[secondEnrollmentId],
    'switching enrollment on /student must not duplicate /ai-practice/recommendations',
  ).toBe(1);

  // 4. Reloading /student while Alex is already persisted open in localStorage does not duplicate /recommendations
  recRequestsByEnrollment[secondEnrollmentId] = 0;
  await page.reload();
  await waitForWorkspaceReady(page, 'student', 'Hôm nay');
  await expect(page.getByTestId('learner-ai-popup')).toBeVisible();
  await expect(page.getByTestId('learner-ai-popup')).toContainText('Thuyết trình báo cáo tuần');
  expect(
    recRequestsByEnrollment[secondEnrollmentId],
    'reloading /student with Alex persisted open must not duplicate /ai-practice/recommendations',
  ).toBe(1);
});
