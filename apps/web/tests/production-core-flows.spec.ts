import { expect, test } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const adminId = '00000000-0000-4000-8000-000000000101';
const studentId = '00000000-0000-4000-8000-000000000102';
const teacherId = '00000000-0000-4000-8000-000000000103';
const courseTrialId = '00000000-0000-4000-8000-000000000201';
const courseExamId = '00000000-0000-4000-8000-000000000202';
const enrollmentId = '00000000-0000-4000-8000-000000000301';
const requestId = '00000000-0000-4000-8000-000000000401';
const availabilityId = '00000000-0000-4000-8000-000000000501';

const adminUser: User = {
  id: adminId,
  display_name: 'Quản trị FluentDuo',
  email: 'admin@example.invalid',
  roles: ['admin'],
  permissions: [...ADMIN_PERMISSIONS],
  admin_roles: [
    { id: '00000000-0000-4000-8000-000000000099', slug: 'super_admin', name: 'Super Admin' },
  ],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

const studentUser: User = {
  id: studentId,
  display_name: 'Minh Học Viên',
  email: 'student@example.invalid',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

const dashboardData = {
  as_of: '2026-12-03T10:00:00Z',
  today: '2026-12-03',
  from: '2026-11-04',
  to: '2026-12-03',
  from_instant: '2026-11-03T17:00:00Z',
  to_exclusive: '2026-12-03T17:00:00Z',
  counts: { active_students: 20, active_teachers: 5, active_enrollments: 18, active_courses: 4 },
  receipts: { amount_vnd: 3600000, count: 2 },
  refunds: { amount_vnd: 0, count: 0 },
  bank_exceptions: 0,
  pending_refunds: { count: 0, items: [] },
  lessons_today: { count: 0, items: [] },
  pending_payments: { count: 0, items: [] },
  admissions: { pending: 1, needs_information: 0 },
  overdue_lessons: { count: 0, items: [] },
  low_credits: { count: 0, items: [] },
};

test('streamlined Admin UI hides BI deferred-revenue, reconciliation clutter, and bloated sidebar items', async ({
  page,
}) => {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: adminUser });
    if (path === '/api/v1/admin/dashboard') return route.fulfill({ json: dashboardData });
    if (path === '/api/v1/enrollments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: courseTrialId,
              course_title_snapshot: 'Tiếng Anh Công Việc 1-1',
              package_units_snapshot: 12,
              agreed_price_vnd: 3600000,
              onboarding_policy_snapshot: 'flexible',
              onboarding_status: 'not_applicable',
              status: 'active',
              version: 1,
              created_at: '2026-11-01T00:00:00Z',
              student_display_name: 'Minh Học Viên',
              mentor_display_name: 'Cô Lan',
              credits_available: 1,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({
        json: {
          id: enrollmentId,
          student_id: studentId,
          mentor_id: teacherId,
          course_id: courseTrialId,
          course_title_snapshot: 'Tiếng Anh Công Việc 1-1',
          package_units_snapshot: 12,
          agreed_price_vnd: 3600000,
          onboarding_policy_snapshot: 'flexible',
          onboarding_status: 'not_applicable',
          status: 'active',
          version: 1,
          created_at: '2026-11-01T00:00:00Z',
          student_display_name: 'Minh Học Viên',
          mentor_display_name: 'Cô Lan',
          credits_available: 1,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          totals: { available: 1, reserved: 0, consumed: 0, total: 1 },
          items: [],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-lots`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 1, lesson_reserved: 0, refund_held: 0, consumed: 0, refunded: 0 },
          lots: [],
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/payment-order-quote`) {
      return route.fulfill({
        json: {
          available: true,
          credit_units: 12,
          min_credit_units: 1,
          max_credit_units: 24,
          amount_vnd: 3600000,
          can_choose_credit_units: true,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/refund-quote`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          requested_units: 1,
          max_refundable_units: 0,
          amount_vnd: 0,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 1, lesson_reserved: 0, refund_held: 0, consumed: 0, refunded: 0 },
          allocations: [],
        },
      });
    }
    if (path === '/api/v1/payment-records') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/billing/webhook-events') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/payment-orders') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin');

  const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await expect(nav.getByRole('link', { name: 'Khóa học & Giáo trình' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Lịch học 1-1' })).toBeVisible();
  await expect(nav.getByText('Ngân hàng câu hỏi')).toHaveCount(0);
  await expect(nav.getByText('Khiếu nại buổi học')).toHaveCount(0);
  await expect(nav.getByText('Dạy thay buổi học')).toHaveCount(0);
  await expect(nav.getByText('Báo cáo tài chính & BI')).toHaveCount(0);

  await expect(page.getByText('Doanh thu chưa thực hiện')).toHaveCount(0);
  await expect(page.getByText('Đối soát chuyển khoản')).toHaveCount(0);
  await expect(page.getByText('Vận hành & hàng đợi')).toHaveCount(0);
  await expect(page.getByText('Hàng đợi xử lý')).toHaveCount(0);

  await page.goto(`/admin/thanh-toan?ho-so=${enrollmentId}`);
  await expect(page.getByRole('tab', { name: 'Tổng quan' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Giao dịch' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Thanh toán QR' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Số buổi học' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Đối soát' })).toHaveCount(0);
  await expect(page.getByText('Hộp thư đối soát chuyển khoản')).toHaveCount(0);
});

test('learner catalog recommends starting lesson by CEFR and starts free 1-1 trial directly into booking', async ({
  page,
}) => {
  const futureStart = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  futureStart.setMinutes(0, 0, 0);
  const futureEnd = new Date(futureStart.getTime() + 60 * 60 * 1000);

  let submittedBody: Record<string, unknown> | undefined;
  let enrolled = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'test-csrf' } });
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({
        json: {
          trial_used: false,
          items: [
            {
              id: courseTrialId,
              code: 'CAREER-12',
              title: 'Tiếng Anh Công Việc & Phỏng Vấn 1-1',
              description: 'Luyện họp nhóm, kể dự án và phỏng vấn 1 kèm 1.',
              cefr_from: 'A1',
              cefr_to: 'B2',
              package_units: 12,
              lesson_duration_minutes: 60,
              price_vnd: 3600000,
              onboarding_policy: 'flexible',
              syllabus_json: [
                { title: 'Chặng 1: Nền tảng công việc', lessons_count: 4 },
                { title: 'Chặng 2: Báo cáo & Phỏng vấn', lessons_count: 4 },
                { title: 'Chặng 3: Phản biện tình huống', lessons_count: 4 },
              ],
              active: true,
              version: 1,
              created_at: '2026-11-01T00:00:00Z',
              is_trial_eligible: true,
              already_enrolled: false,
              active_enrollment_id: null,
            },
            {
              id: courseExamId,
              code: 'IELTS-12',
              title: 'IELTS Speaking Intensive',
              description: 'Luyện đề IELTS Speaking Part 1–3.',
              cefr_from: 'B1',
              cefr_to: 'C1',
              package_units: 12,
              lesson_duration_minutes: 60,
              price_vnd: 4800000,
              onboarding_policy: 'diagnostic_required',
              syllabus_json: [{ title: 'Part 1 Fluency', lessons_count: 6 }],
              active: true,
              version: 1,
              created_at: '2026-11-02T00:00:00Z',
              is_trial_eligible: false,
              already_enrolled: false,
              active_enrollment_id: null,
            },
          ],
        },
      });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({
        json: {
          items: [
            {
              id: teacherId,
              display_name: 'Cô Lan',
              headline: null,
              bio: '7 năm dạy tiếng Anh công việc 1-1.',
              specialties: '',
              timezone: 'Asia/Ho_Chi_Minh',
              created_at: '2026-10-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/lesson-slots') {
      return route.fulfill({
        json: [
          {
            availability_id: availabilityId,
            teacher_id: teacherId,
            starts_at: futureStart.toISOString(),
            ends_at: futureEnd.toISOString(),
          },
        ],
      });
    }
    if (path === '/api/v1/student/enrollment-request' && req.method() === 'POST') {
      submittedBody = req.postDataJSON() as Record<string, unknown>;
      enrolled = true;
      return route.fulfill({
        status: 201,
        json: {
          id: requestId,
          student_id: studentId,
          course_id: courseTrialId,
          mentor_id: teacherId,
          request_kind: 'trial',
          student_name: 'Minh Học Viên',
          course_name: 'Tiếng Anh Công Việc & Phỏng Vấn 1-1',
          mentor_name: 'Cô Lan',
          status: 'approved',
          enrollment_id: enrollmentId,
          reason: null,
          version: 1,
          created_at: '2026-12-03T10:00:00Z',
        },
      });
    }
    const enrollmentRecord = {
      id: enrollmentId,
      student_id: studentId,
      mentor_id: teacherId,
      course_id: courseTrialId,
      course_title_snapshot: 'Tiếng Anh Công Việc & Phỏng Vấn 1-1',
      package_units_snapshot: 12,
      agreed_price_vnd: 3600000,
      onboarding_policy_snapshot: 'flexible',
      onboarding_status: 'not_applicable',
      status: 'active',
      version: 1,
      created_at: '2026-12-03T10:00:00Z',
      student_display_name: 'Minh Học Viên',
      mentor_display_name: 'Cô Lan',
    };
    if (path === '/api/v1/enrollments') {
      return route.fulfill({
        json: {
          items: enrolled ? [enrollmentRecord] : [],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: enrollmentRecord });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          balance: { available: 1, reserved: 0, consumed: 0, total: 1 },
          items: [],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/booking-options`) {
      return route.fulfill({
        json: {
          earliest_slot: futureStart.toISOString(),
          latest_slot: new Date(futureStart.getTime() + 20 * 24 * 60 * 60 * 1000).toISOString(),
          lesson_duration_minutes: 60,
          credits: { available: 1, reserved: 0, consumed: 0, total: 1 },
          lesson_kind: 'regular',
          first_paid_lesson_mentor_only: true,
          first_payment_confirmed: true,
          single_block: null,
          series_block: 'INSUFFICIENT_CREDITS',
          min_weeks: 2,
          max_weeks: 8,
          default_weeks: 4,
          week_options: [2, 3, 4],
        },
      });
    }
    if (path === '/api/v1/scheduling/limits') {
      return route.fulfill({
        json: {
          min_notice_hours: 2,
          max_booking_days: 30,
          cancellation_notice_hours: 12,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/student/khoa-hoc');
  await expect(page).toHaveURL(/\/student\/de-xuat\/khoa-hoc$/);

  await expect(page.getByTestId('student-pre-enrollment-shell')).toBeVisible();
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveCount(0);
  const preNav = page.getByTestId('pre-enrollment-nav');
  await expect(preNav.getByRole('link')).toHaveCount(2);
  await expect(preNav.getByRole('link', { name: 'Đề xuất', exact: true })).toBeVisible();
  await expect(preNav.getByRole('link', { name: 'Lộ trình', exact: true })).toHaveCount(0);
  await expect(preNav.getByRole('link', { name: 'Khóa học', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toHaveCount(0);
  await expect(page.getByTestId('personalized-curriculum-card')).toHaveCount(0);

  await page.getByLabel('Trình độ hiện tại').selectOption('A1');
  await expect(page.getByText(/Chặng 1: Nền tảng công việc · Bài 1/)).toBeVisible();

  await page.getByLabel('Trình độ hiện tại').selectOption('B1');
  await expect(page.getByText(/Chặng 3: Phản biện tình huống · Bài 9/)).toBeVisible();

  await page.getByRole('link', { name: 'Học thử 1-1 miễn phí' }).click();
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await page.getByTestId(`trial-teacher-book-btn-${teacherId}`).click();
  await expect(page.getByTestId('book-trial-slot-modal')).toBeVisible();
  await page.getByTestId('trial-popup-confirm').click();

  await expect(page).toHaveURL(new RegExp(`/student/lich-hoc\\?ho-so=${enrollmentId}&dat=1$`));
  expect(submittedBody).toEqual({
    course_id: courseTrialId,
    mentor_id: teacherId,
    request_kind: 'trial',
    initial_slot: {
      availability_id: availabilityId,
      starts_at: futureStart.toISOString(),
    },
  });
  await expect(page.locator('[data-workspace-shell="learner"]')).toBeVisible();
  await expect(page).toHaveTitle('Học viên · FluentDuo');
  const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await expect(nav.getByRole('link', { name: 'Học phí', exact: true })).toBeVisible();
  await expect(page.getByText(/1\. Chọn giáo viên & số buổi \(1 buổi khả dụng\)/)).toBeVisible();
});

test('hard-gates /student and /student/* until onboarding interview and initial assessment are completed', async ({
  page,
}) => {
  let step: 'goal' | 'portrait' | 'completed' = 'goal';
  let assessmentRevision = 0;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'test-csrf' } });
    if (path === '/api/v1/student/first-conversation' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          available: true,
          step,
          offer_pending: step !== 'completed',
          answers: {
            goal: step === 'goal' ? undefined : 'work',
            capacity: step === 'goal' ? undefined : 'steady',
          },
          goal_hint: null,
          guidance: null,
          proposal:
            step === 'completed'
              ? {
                  headline: 'Lộ trình tuần đầu',
                  reason: 'Dựa trên mục tiêu công việc và phần Nghe.',
                  activities: [],
                }
              : null,
          version: step === 'completed' ? 3 : 1,
          assessment_enabled: true,
          assessment_revision: assessmentRevision,
          assessment_pending: false,
          assessment_consent: false,
        },
      });
    }
    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          mode: 'deep',
          onboarding_step: 'portrait',
          onboarding_version: 1,
          blueprint: 'deep-placement-v1',
          speaking_mode: 'fixture',
          speaking_prompt: 'Tell a coworker about a time a plan changed.',
          listening: null,
          deep_exam: null,
          session: null,
        },
      });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({
        json: {
          trial_used: false,
          items: [
            {
              id: '55555555-5555-4555-8555-555555555501',
              code: 'TRIAL-FREE-2',
              title: 'Học thử 1-1 miễn phí',
              description: '2 buổi học thử 1-1 miễn phí với giáo viên.',
              cefr_from: 'A1',
              cefr_to: 'B2',
              package_units: 2,
              lesson_duration_minutes: 60,
              price_vnd: 0,
              onboarding_policy: 'flexible',
              syllabus_json: [{ title: 'Chẩn đoán & phản xạ 1-1', lessons_count: 2 }],
              active: true,
              version: 1,
              created_at: '2026-11-01T00:00:00Z',
              is_trial_eligible: true,
              already_enrolled: false,
              active_enrollment_id: null,
            },
          ],
        },
      });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({
        json: { framework: null, modules: [], packages: [], notice: null },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. Interview not finished -> /student and /student/* hard-redirect to /student/bat-dau (no AI/sidebar)
  await page.goto('/student');
  await expect(page).toHaveURL(/\/student\/bat-dau$/);
  await expect(page.locator('.learner-fleet-rail')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Trợ lý học tập' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lưu và làm sau' })).toHaveCount(0);

  await page.goto('/student/khoa-hoc');
  await expect(page).toHaveURL(/\/student\/bat-dau$/);

  await page.goto('/student/khoi-dong');
  await expect(page).toHaveURL(/\/student\/bat-dau$/);

  // 2. Interview portrait reached, assessment not submitted yet -> /student* redirects to /student/bat-dau/danh-gia
  step = 'portrait';
  await page.goto('/student/lo-trinh');
  await expect(page).toHaveURL(/\/student\/bat-dau\/danh-gia$/);
  await expect(page.getByRole('button', { name: 'Xem đề xuất trước, đánh giá sau' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('link', { name: 'Lưu và thoát' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Về cuộc trò chuyện' })).toHaveCount(0);

  const shell = page.locator('.aw-shell');
  await expect(shell).toHaveClass(/fd-public/);
  await expect(shell).toHaveCSS('background-color', 'rgb(250, 248, 245)');

  const startBtn = page.getByRole('button', { name: /Bắt đầu đánh giá đầu vào/ });
  await expect(startBtn).toHaveCSS('background-color', 'rgb(185, 56, 36)');
  await expect(startBtn).toHaveCSS('color', 'rgb(255, 255, 255)');

  const skipBox = await page.locator('.journey-skip-link').boundingBox();
  expect(skipBox?.width ?? 0).toBeLessThanOrEqual(2);

  // 3. Completed interview + submitted assessment (0 enrollments) -> /student redirects cleanly to standalone /student/de-xuat with 1-session trial CTA + fallback
  step = 'completed';
  assessmentRevision = 1;
  await page.goto('/student');
  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expect(page.getByTestId('student-pre-enrollment-shell')).toBeVisible();
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveCount(0);
  await expect(page.getByTestId('student-zero-enrollment-hub')).toHaveCount(0);
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByTestId('pre-enrollment-roadmap-fallback')).toBeVisible();
  await expect(
    page
      .getByTestId('trial-offer-card')
      .getByRole('heading', { name: 'Đặt buổi học thử miễn phí' }),
  ).toBeVisible();
});

test('1-click email verification activates without password and opens /student/bat-dau', async ({
  page,
}) => {
  const token = '11111111-1111-4111-8111-111111111111.' + '8'.repeat(64);
  let verifyBody: Record<string, unknown> | null = null;
  let verified = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    }
    if (path === '/api/v1/auth/me') {
      return route.fulfill(
        verified ? { json: studentUser } : { status: 401, json: { code: 'UNAUTHENTICATED' } },
      );
    }
    if (path === '/api/v1/admissions/verify-email' && req.method() === 'POST') {
      verifyBody = req.postDataJSON() as Record<string, unknown>;
      verified = true;
      return route.fulfill({
        status: 201,
        json: {
          email: studentUser.email,
          user: studentUser,
          csrf_token: 'f'.repeat(64),
          mfa_required: false,
        },
      });
    }
    if (path === '/api/v1/student/first-conversation') {
      return route.fulfill({
        json: {
          available: true,
          step: 'goal',
          offer_pending: true,
          answers: {},
          goal_hint: null,
          guidance: null,
          proposal: null,
          version: 1,
          assessment_enabled: true,
          assessment_revision: 0,
          assessment_pending: false,
          assessment_consent: false,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.goto(`/xac-minh-email#token=${token}`);
  await expect(page.getByRole('heading', { name: 'Xác minh email', exact: true })).toBeVisible();
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Xác minh và bắt đầu', exact: true }).click();
  await expect.poll(() => verifyBody).toEqual({ token });
  await expect(page).toHaveURL(/\/student\/bat-dau$/);
  await expect(page.getByRole('list', { name: 'Tiến trình cuộc trò chuyện' })).toBeVisible();
});

test('learner can open and dismiss floating Trợ lý học tập popup without shifting main width and preference persists', async ({
  page,
}) => {
  const activeEnrollment = {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
    course_id: courseTrialId,
    course_title_snapshot: 'Tiếng Anh Công Việc & Phỏng Vấn 1-1',
    package_units_snapshot: 12,
    agreed_price_vnd: 3600000,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: '2026-12-03T10:00:00Z',
  };
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [activeEnrollment], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: activeEnrollment });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 4, reserved: 0, consumed: 0 } },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student');

  const aiPanel = page.getByRole('region', { name: 'Trợ lý học tập' });
  const headerToggle = page.getByTestId('learner-ai-toggle');
  const floatingFab = page.getByTestId('learner-ai-fab');

  // Floating popup is closed by default so workspace uses full width
  await expect(aiPanel).toHaveCount(0);
  await expect(floatingFab).toBeVisible();
  await expect(floatingFab).toHaveAttribute('aria-expanded', 'false');
  await expect(headerToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(headerToggle).toHaveAttribute('aria-expanded', 'false');

  const initialMainWidth = (await page.locator('main#main').boundingBox())?.width ?? 0;
  expect(initialMainWidth).toBeGreaterThan(0);

  // Open via topbar AI toggle — floating popup overlays without squeezing main#main
  await headerToggle.click();
  await expect(aiPanel).toBeVisible();
  await expect(page.getByTestId('learner-ai-popup')).toBeVisible();
  await expect(headerToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(headerToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(floatingFab).toBeVisible();
  await expect(floatingFab).toHaveAttribute('aria-expanded', 'true');

  const openMainWidth = (await page.locator('main#main').boundingBox())?.width ?? 0;
  expect(Math.abs(openMainWidth - initialMainWidth)).toBeLessThanOrEqual(2);

  // Persists open state across reload
  await page.reload();
  await expect(aiPanel).toBeVisible();
  await expect(floatingFab).toHaveAttribute('aria-expanded', 'true');

  // Dismiss via Escape key
  await page.keyboard.press('Escape');
  await expect(aiPanel).toHaveCount(0);
  await expect(floatingFab).toHaveAttribute('aria-expanded', 'false');
  await expect(headerToggle).toHaveAttribute('aria-pressed', 'false');

  // Re-open via bottom-right floating launcher and close via popup close button
  await floatingFab.click();
  await expect(aiPanel).toBeVisible();
  await expect(floatingFab).toHaveAttribute('aria-expanded', 'true');

  await page.getByTestId('learner-ai-close').click();
  await expect(aiPanel).toHaveCount(0);
  await expect(floatingFab).toHaveAttribute('aria-expanded', 'false');

  // Persists closed state across reload
  await page.reload();
  await expect(aiPanel).toHaveCount(0);
  await expect(floatingFab).toBeVisible();
});

test('Quick Assessment workspace renders focused 2-skill layout, single-question nav, honest save state, and mobile zero-overflow', async ({
  page,
}) => {
  let submitted = false;
  let savedAnswers: Record<string, string> = {};

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          mode: 'legacy_quick',
          onboarding_step: 'portrait',
          onboarding_version: 1,
          blueprint: 'quick-check-v1',
          speaking_mode: 'fixture',
          speaking_prompt: 'Tell a coworker about a time a plan changed.',
          deep_exam: null,
          listening: {
            audio_path: '/audio/quick-check-listening-v1.wav',
            questions: [
              {
                id: 'purpose',
                title: 'Hai người đang bàn chủ yếu về việc gì?',
                options: {
                  a: 'Đổi lịch buổi trao đổi của nhóm',
                  b: 'Tuyển thêm người cho nhóm',
                  c: 'Chọn một dự án mới',
                },
              },
              {
                id: 'category',
                title: 'Vì sao hai người phải thay đổi kế hoạch?',
                options: {
                  a: 'Một thành viên nghỉ ốm',
                  b: 'Phòng họp đã được đặt cho việc khác',
                  c: 'Nhóm chưa hoàn thành công việc',
                },
              },
              {
                id: 'time',
                title: 'Lịch mới là khi nào?',
                options: {
                  a: 'Thứ Năm lúc 2 giờ chiều',
                  b: 'Thứ Sáu lúc 10 giờ sáng',
                  c: 'Thứ Sáu lúc 2 giờ chiều',
                },
              },
              {
                id: 'preparation',
                title: 'Mỗi người cần chuẩn bị gì?',
                options: {
                  a: 'Một câu hỏi về dự án',
                  b: 'Một bản cập nhật ngắn',
                  c: 'Một bản báo cáo đầy đủ',
                },
              },
            ],
          },
          session: {
            version: submitted ? 2 : 1,
            evidence_revision: submitted ? 1 : 0,
            listening_answers: savedAnswers,
            listening_result: submitted ? { gist: 2, details: 1 } : null,
            responses: {},
            flagged_questions: [],
            diagnostic_result: null,
            started_at: null,
            submitted_at: null,
            speaking_status: 'not_started',
            speaking_result: null,
            consent: false,
            consent_matches_mode: false,
            can_upload: true,
          },
        },
      });
    }
    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'PATCH') {
      const body = req.postDataJSON() as { action?: string; answers?: Record<string, string> };
      if (body.answers) savedAnswers = body.answers;
      if (body.action === 'submit_listening') submitted = true;
      return new Promise((resolve) => setTimeout(resolve, 60)).then(() =>
        route.fulfill({ status: 204 }),
      );
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/student/bat-dau/danh-gia');

  await expect(page.getByRole('button', { name: 'Xem đề xuất trước' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lưu và thoát' })).toHaveCount(0);

  const skillNav = page.getByRole('navigation', { name: 'Các phần đánh giá' });
  await expect(skillNav).toBeVisible();
  await expect(skillNav).toContainText('01 Listening');
  await expect(skillNav).toContainText('02 Speaking');
  await expect(skillNav).not.toContainText('Reading');
  await expect(skillNav).not.toContainText('Writing');

  await expect(page.getByText('Đã trả lời 0 câu hỏi')).toBeVisible();
  const submitBtn = page.getByRole('button', { name: 'Nộp phần Nghe', exact: true });
  await expect(submitBtn).toBeDisabled();

  // Waveform audio player replaces native browser controls + Tabler icons replace raw Unicode dots
  await expect(page.getByRole('button', { name: 'Phát đoạn hội thoại' })).toBeVisible();
  const waveformSlider = page.getByRole('slider', { name: 'Vị trí phát đoạn hội thoại' });
  await expect(waveformSlider).toBeVisible();
  await expect(waveformSlider.locator('.aw-wave-bar')).toHaveCount(48);

  const qNav = page.getByRole('navigation', { name: 'Chọn câu hỏi phần Nghe' });
  await expect(qNav.locator('svg')).toHaveCount(4);
  await expect(qNav).not.toContainText('●');
  await expect(qNav).not.toContainText('○');
  await expect(page.locator('.aw-qnav-legend')).not.toContainText('●');
  await expect(page.locator('.aw-qnav-legend')).not.toContainText('○');

  await page.getByRole('radio', { name: /Đổi lịch buổi trao đổi của nhóm/ }).check();
  await page.getByRole('button', { name: 'Lưu tiến độ', exact: true }).click();
  await expect(page).toHaveURL(/\/student\/bat-dau\/danh-gia$/);
  await expect(page.getByText('Đã lưu tiến độ')).toBeVisible();

  await page.getByRole('button', { name: 'Câu tiếp theo', exact: true }).click();
  await page.getByRole('radio', { name: /Phòng họp đã được đặt cho việc khác/ }).check();
  await expect(page.getByText('Đã trả lời 2 câu hỏi')).toBeVisible();

  await page.getByRole('button', { name: 'Câu trước', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Đổi lịch buổi trao đổi của nhóm/ })).toBeChecked();

  await page
    .getByRole('navigation', { name: 'Chọn câu hỏi phần Nghe' })
    .getByRole('button', { name: /Câu 3/ })
    .click();
  await page.getByRole('radio', { name: /Thứ Năm lúc 2 giờ chiều/ }).check();
  await page.getByRole('button', { name: 'Câu tiếp theo', exact: true }).click();
  await page.getByRole('radio', { name: /Một bản cập nhật ngắn/ }).check();

  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  await expect(page.getByRole('heading', { name: 'Kết quả đánh giá', exact: true })).toBeVisible();
  await expect(page.getByText('2 / 2')).toBeVisible();
  await expect(page.getByText('1 / 2')).toBeVisible();
  await expect(page.getByText('Nói chưa đánh giá.')).toBeVisible();
  const quickAiSummary = page.getByTestId('quick-ai-summary');
  await expect(quickAiSummary).toBeVisible();
  await expect(quickAiSummary).toContainText('Nhận xét kết quả');
  await expect(quickAiSummary).toContainText('3/4');
  const quickShellNavyLeaks = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('.aw-shell, .aw-shell *'));
    return nodes.filter((el) => {
      const s = getComputedStyle(el);
      return (
        s.color.includes('13, 28, 77') ||
        s.backgroundColor.includes('13, 28, 77') ||
        s.borderTopColor.includes('13, 28, 77')
      );
    }).length;
  });
  expect(quickShellNavyLeaks).toBe(0);
  await expect(page.locator('body')).not.toContainText('/100');

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('zero-enrollment /student after onboarding redirects to standalone /student/de-xuat without rejected onboarding hub card', async ({
  page,
}) => {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/student');

  await expect(page).toHaveURL(/\/student\/de-xuat$/);
  await expect(page.getByTestId('student-pre-enrollment-shell')).toBeVisible();
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveCount(0);
  await expect(page.getByTestId('student-zero-enrollment-hub')).toHaveCount(0);
  await expect(page.getByTestId('trial-offer-card')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Chọn gói học' })).toHaveAttribute(
    'href',
    '/student/de-xuat/khoa-hoc',
  );
});

test('Deep 7-Part Assessment renders 40-question Part matrix, zero-Navy portaled submit dialog, split-pane Reading, review + transcript toggle, and zero overflow', async ({
  page,
}) => {
  let version = 1;
  let submitted = false;
  let savedResponses: Record<string, 'a' | 'b' | 'c' | 'd'> = {};
  let savedFlagged: string[] = [];

  const parts = [
    {
      part: 1,
      skill: 'listening',
      title: 'Part 1 · Mô tả tranh',
      instruction: 'Quan sát ảnh và nghe 4 câu mô tả.',
      question_count: 3,
    },
    {
      part: 2,
      skill: 'listening',
      title: 'Part 2 · Hỏi – Đáp',
      instruction: 'Nghe câu hỏi và 3 phản hồi.',
      question_count: 5,
    },
    {
      part: 3,
      skill: 'listening',
      title: 'Part 3 · Hội thoại ngắn',
      instruction: 'Nghe hội thoại và trả lời 3 câu.',
      question_count: 6,
    },
    {
      part: 4,
      skill: 'listening',
      title: 'Part 4 · Bài nói ngắn',
      instruction: 'Nghe bài nói ngắn và trả lời 3 câu.',
      question_count: 6,
    },
    {
      part: 5,
      skill: 'reading',
      title: 'Part 5 · Hoàn thành câu',
      instruction: 'Chọn từ điền vào chỗ trống.',
      question_count: 8,
    },
    {
      part: 6,
      skill: 'reading',
      title: 'Part 6 · Điền đoạn văn',
      instruction: 'Chọn phương án khớp mạch văn.',
      question_count: 4,
    },
    {
      part: 7,
      skill: 'reading',
      title: 'Part 7 · Đọc hiểu văn bản',
      instruction: 'Đọc văn bản đơn và văn bản kép.',
      question_count: 8,
    },
  ] as const;

  function buildDeepExam(reveal: boolean) {
    const groups: Array<Record<string, unknown>> = [];
    const questions: Array<Record<string, unknown>> = [];
    let order = 1;

    for (let i = 1; i <= 3; i++) {
      const gid = `p1-0${i}`;
      groups.push({
        group_id: gid,
        part: 1,
        skill: 'listening',
        title: `Part 1 · Mô tả tranh 0${i}`,
        audio_path: `/audio/deep/p1-0${i}.wav`,
        image_path: `/images/assessment/part1-0${i}.jpg`,
        image_alt: `Editorial office scene ${i}`,
        ...(reveal && {
          transcript_en:
            '(A) A lamp is sitting on a shelf above some notebooks.\n(B) Someone is plugging a lamp into a wall outlet.',
          translation_vi: '(A) Một chiếc đèn đang đặt trên kệ phía trên vài cuốn sổ.',
        }),
      });
      const ans = savedResponses[gid] ?? null;
      questions.push({
        id: gid,
        order_index: order++,
        part: 1,
        skill: 'listening',
        group_id: gid,
        cefr: 'A1',
        prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
        audio_only_options: true,
        options: [
          { key: 'a', text: reveal ? 'A lamp is sitting on a shelf above some notebooks.' : '' },
          { key: 'b', text: reveal ? 'Someone is plugging a lamp into a wall outlet.' : '' },
          { key: 'c', text: reveal ? 'The notebooks have been scattered across the floor.' : '' },
          { key: 'd', text: reveal ? 'A chair is being pushed under the desk.' : '' },
        ],
        ...(reveal && {
          review: {
            user_answer: ans,
            correct_answer: 'a',
            is_correct: ans === 'a',
            explanation_vi: 'Ảnh cho thấy đèn đặt trên kệ phía trên chồng sổ.',
          },
        }),
      });
    }

    for (let i = 1; i <= 5; i++) {
      const gid = `p2-0${i}`;
      groups.push({
        group_id: gid,
        part: 2,
        skill: 'listening',
        title: `Part 2 · Hỏi – Đáp 0${i}`,
        audio_path: `/audio/deep/p2-0${i}.wav`,
        ...(reveal && {
          transcript_en:
            'Q: When does the quarterly budget review start?\n(A) In the main room.\n(B) At two-thirty.\n(C) Yes, approved.',
          translation_vi: 'Hỏi: Cuộc họp ngân sách bắt đầu khi nào?\n(B) Lúc 2 giờ 30 chiều nay.',
        }),
      });
      const ans = savedResponses[gid] ?? null;
      questions.push({
        id: gid,
        order_index: order++,
        part: 2,
        skill: 'listening',
        group_id: gid,
        cefr: i <= 2 ? 'A2' : 'B1',
        prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
        audio_only_options: true,
        options: [
          { key: 'a', text: reveal ? 'In the main conference room.' : '' },
          { key: 'b', text: reveal ? 'At two-thirty this afternoon.' : '' },
          { key: 'c', text: reveal ? 'Yes, the budget was approved.' : '' },
        ],
        ...(reveal && {
          review: {
            user_answer: ans,
            correct_answer: 'b',
            is_correct: ans === 'b',
            explanation_vi: 'Câu hỏi When yêu cầu mốc thời gian -> At two-thirty.',
            spoken_prompt_en: 'When does the quarterly budget review start?',
          },
        }),
      });
    }

    for (let g = 1; g <= 2; g++) {
      const gid = `p3-g0${g}`;
      groups.push({
        group_id: gid,
        part: 3,
        skill: 'listening',
        title: `Part 3 · Hội thoại 0${g}`,
        audio_path: `/audio/deep/p3-g0${g}.wav`,
        ...(reveal && {
          transcript_en: 'Man: Did Orion Logistics confirm?\nWoman: They moved it to Wednesday.',
          translation_vi: 'Khách hàng đề nghị dời sang thứ Tư.',
        }),
      });
      for (let q = 1; q <= 3; q++) {
        const qid = `${gid}-q${q}`;
        const ans = savedResponses[qid] ?? null;
        questions.push({
          id: qid,
          order_index: order++,
          part: 3,
          skill: 'listening',
          group_id: gid,
          cefr: q === 3 ? 'B2' : 'B1',
          prompt: `Part 3 dialogue question ${g}.${q}?`,
          audio_only_options: false,
          options: [
            { key: 'a', text: 'To reschedule a demo' },
            { key: 'b', text: 'To cancel a lease' },
            { key: 'c', text: 'To hire a trainer' },
            { key: 'd', text: 'To order chairs' },
          ],
          ...(reveal && {
            review: {
              user_answer: ans,
              correct_answer: 'a',
              is_correct: ans === 'a',
              explanation_vi: 'Hội thoại nêu rõ việc dời lịch demo.',
            },
          }),
        });
      }
    }

    for (let g = 1; g <= 2; g++) {
      const gid = `p4-g0${g}`;
      groups.push({
        group_id: gid,
        part: 4,
        skill: 'listening',
        title: `Part 4 · Bài nói 0${g}`,
        audio_path: `/audio/deep/p4-g0${g}.wav`,
        ...(reveal && {
          transcript_en: 'Attention passengers, gate B4 is now boarding.',
          translation_vi: 'Hành khách chú ý, cửa B4 đang mời lên tàu.',
        }),
      });
      for (let q = 1; q <= 3; q++) {
        const qid = `${gid}-q${q}`;
        const ans = savedResponses[qid] ?? null;
        questions.push({
          id: qid,
          order_index: order++,
          part: 4,
          skill: 'listening',
          group_id: gid,
          cefr: g === 2 && q === 3 ? 'C1' : q === 1 ? 'B1' : 'B2',
          prompt: `Part 4 talk question ${g}.${q}?`,
          audio_only_options: false,
          options: [
            { key: 'a', text: 'A schedule announcement' },
            { key: 'b', text: 'A product recall' },
            { key: 'c', text: 'A hiring fair' },
            { key: 'd', text: 'A charity run' },
          ],
          ...(reveal && {
            review: {
              user_answer: ans,
              correct_answer: 'a',
              is_correct: ans === 'a',
              explanation_vi: 'Bài nói là thông báo lịch trình.',
            },
          }),
        });
      }
    }

    for (let i = 1; i <= 8; i++) {
      const gid = `p5-0${i}`;
      groups.push({ group_id: gid, part: 5, skill: 'reading', title: `Part 5 · Câu 0${i}` });
      const ans = savedResponses[gid] ?? null;
      questions.push({
        id: gid,
        order_index: order++,
        part: 5,
        skill: 'reading',
        group_id: gid,
        cefr: i <= 3 ? 'A2' : i <= 5 ? 'B1' : i <= 7 ? 'B2' : 'C1',
        prompt: `Ms. Sato usually ______ to the office by train (item ${i}).`,
        audio_only_options: false,
        options: [
          { key: 'a', text: 'commute' },
          { key: 'b', text: 'commutes' },
          { key: 'c', text: 'commuting' },
          { key: 'd', text: 'commuted' },
        ],
        ...(reveal && {
          review: {
            user_answer: ans,
            correct_answer: 'b',
            is_correct: ans === 'b',
            explanation_vi: 'Chủ ngữ số ít hiện tại đơn -> commutes.',
          },
        }),
      });
    }

    groups.push({
      group_id: 'p6-g01',
      part: 6,
      skill: 'reading',
      title: 'Part 6 · Điền đoạn văn 01',
      passages: [
        {
          label: 'Thông báo nội bộ',
          heading: 'NOTICE: Underground Garage Maintenance',
          body: 'Vehicles must be [29] before Friday. Permit holders park at no [30] charge.\n\n[31] Contact us [32] you need help.',
        },
      ],
      ...(reveal && { translation_vi: 'Thông báo bảo trì tầng hầm B2.' }),
    });
    for (let q = 1; q <= 4; q++) {
      const qid = `p6-g01-q${q}`;
      const blankNum = 28 + q;
      const ans = savedResponses[qid] ?? null;
      questions.push({
        id: qid,
        order_index: order++,
        part: 6,
        skill: 'reading',
        group_id: 'p6-g01',
        cefr: q <= 2 ? 'B1' : 'B2',
        prompt: `Choose the best option for blank [${blankNum}].`,
        audio_only_options: false,
        options: [
          { key: 'a', text: 'removed' },
          { key: 'b', text: 'remove' },
          { key: 'c', text: 'removing' },
          { key: 'd', text: 'removal' },
        ],
        ...(reveal && {
          review: {
            user_answer: ans,
            correct_answer: 'a',
            is_correct: ans === 'a',
            explanation_vi: 'Cần dạng phù hợp cho chỗ trống.',
          },
        }),
      });
    }

    groups.push({
      group_id: 'p7-s01',
      part: 7,
      skill: 'reading',
      title: 'Part 7 · Bài đọc đơn 01',
      passages: [
        {
          label: 'Thông báo nhân sự',
          heading: 'Updated Office Cafeteria Hours',
          body: 'Starting June 2, breakfast service opens at 7:30 A.M. instead of 8:00 A.M.',
        },
      ],
      ...(reveal && { translation_vi: 'Bữa sáng mở từ 7:30 kể từ ngày 2/6.' }),
    });
    for (let q = 1; q <= 3; q++) {
      const qid = `p7-s01-q${q}`;
      const ans = savedResponses[qid] ?? null;
      questions.push({
        id: qid,
        order_index: order++,
        part: 7,
        skill: 'reading',
        group_id: 'p7-s01',
        cefr: q <= 2 ? 'A2' : 'B1',
        prompt: `Single passage reading question ${q}?`,
        audio_only_options: false,
        options: [
          { key: 'a', text: '7:30 A.M.' },
          { key: 'b', text: '8:00 A.M.' },
          { key: 'c', text: '9:00 A.M.' },
          { key: 'd', text: '10:00 A.M.' },
        ],
        ...(reveal && {
          review: {
            user_answer: ans,
            correct_answer: 'a',
            is_correct: ans === 'a',
            explanation_vi: 'Thông báo ghi mở lúc 7:30 sáng.',
          },
        }),
      });
    }

    groups.push({
      group_id: 'p7-d01',
      part: 7,
      skill: 'reading',
      title: 'Part 7 · Bài đọc kép 01',
      passages: [
        {
          label: 'Văn bản 1 · Lịch trình',
          heading: 'AsiaFin Summit Schedule',
          body: '10:00 Track 1 | Room B2',
        },
        {
          label: 'Văn bản 2 · Email cập nhật',
          heading: 'Schedule Update',
          body: 'Track 1 moved to Main Hall A.',
        },
      ],
      ...(reveal && { translation_vi: 'Nhánh 1 chuyển từ Phòng B2 sang Main Hall A.' }),
    });
    for (let q = 1; q <= 5; q++) {
      const qid = `p7-d01-q${q}`;
      const ans = savedResponses[qid] ?? null;
      questions.push({
        id: qid,
        order_index: order++,
        part: 7,
        skill: 'reading',
        group_id: 'p7-d01',
        cefr: q <= 2 ? 'B2' : 'C1',
        prompt: `Double passage cross-reference question ${q}?`,
        audio_only_options: false,
        options: [
          { key: 'a', text: 'Main Hall A' },
          { key: 'b', text: 'Room B2' },
          { key: 'c', text: 'Room C4' },
          { key: 'd', text: 'Grand Foyer' },
        ],
        ...(reveal && {
          review: {
            user_answer: ans,
            correct_answer: 'a',
            is_correct: ans === 'a',
            explanation_vi: 'Email thông báo chuyển sang Main Hall A.',
          },
        }),
      });
    }

    return {
      bank_version: 'deep-v1',
      recommended_minutes: 25,
      total_questions: 40,
      parts,
      groups,
      questions,
    };
  }

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          mode: 'deep',
          onboarding_step: 'portrait',
          onboarding_version: 1,
          blueprint: 'deep-placement-v1',
          speaking_mode: 'fixture',
          speaking_prompt: 'Tell a coworker about a time a plan changed.',
          listening: null,
          deep_exam: buildDeepExam(submitted),
          session: {
            version,
            evidence_revision: submitted ? 1 : 0,
            listening_answers: {},
            listening_result: null,
            responses: savedResponses,
            flagged_questions: savedFlagged,
            diagnostic_result: submitted
              ? {
                  bank_version: 'deep-v1',
                  total_correct: 2,
                  total_questions: 40,
                  total_percent: 5,
                  listening_correct: 1,
                  listening_total: 20,
                  reading_correct: 1,
                  reading_total: 20,
                  indicative_band: 'A1',
                  evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
                  elapsed_seconds: 95,
                  part_breakdown: [
                    {
                      part: 1,
                      skill: 'listening',
                      label: 'Part 1 · Mô tả tranh',
                      correct: 1,
                      total: 3,
                      percent: 33,
                    },
                    {
                      part: 2,
                      skill: 'listening',
                      label: 'Part 2 · Hỏi – Đáp',
                      correct: 0,
                      total: 5,
                      percent: 0,
                    },
                    {
                      part: 3,
                      skill: 'listening',
                      label: 'Part 3 · Hội thoại ngắn',
                      correct: 0,
                      total: 6,
                      percent: 0,
                    },
                    {
                      part: 4,
                      skill: 'listening',
                      label: 'Part 4 · Bài nói ngắn',
                      correct: 0,
                      total: 6,
                      percent: 0,
                    },
                    {
                      part: 5,
                      skill: 'reading',
                      label: 'Part 5 · Hoàn thành câu',
                      correct: 1,
                      total: 8,
                      percent: 13,
                    },
                    {
                      part: 6,
                      skill: 'reading',
                      label: 'Part 6 · Điền đoạn văn',
                      correct: 0,
                      total: 4,
                      percent: 0,
                    },
                    {
                      part: 7,
                      skill: 'reading',
                      label: 'Part 7 · Đọc hiểu văn bản',
                      correct: 0,
                      total: 8,
                      percent: 0,
                    },
                  ],
                  cefr_breakdown: [
                    { band: 'A1_A2', correct: 2, total: 10, percent: 20 },
                    { band: 'B1', correct: 0, total: 14, percent: 0 },
                    { band: 'B2', correct: 0, total: 11, percent: 0 },
                    { band: 'C1', correct: 0, total: 5, percent: 0 },
                  ],
                  strengths: [],
                  priority_gaps: [2, 3],
                }
              : null,
            started_at: '2026-12-04T03:00:00.000Z',
            submitted_at: submitted ? '2026-12-04T03:02:00.000Z' : null,
            consent: false,
            consent_matches_mode: false,
            can_upload: false,
            speaking_status: 'not_started',
            speaking_result: null,
          },
        },
      });
    }
    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'PATCH') {
      const body = req.postDataJSON() as {
        action: string;
        responses?: Record<string, 'a' | 'b' | 'c' | 'd'>;
        flagged?: string[];
      };
      if (body.action === 'save_responses') {
        if (body.responses) savedResponses = body.responses;
        if (body.flagged) savedFlagged = body.flagged;
        version += 1;
      } else if (body.action === 'submit_assessment') {
        if (body.responses) savedResponses = body.responses;
        submitted = true;
        version += 1;
      }
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/bat-dau/danh-gia');

  // Widened desktop active workspace (82rem) + Part 1 photo + 5-column 40-question Part matrix
  const mainWidth = (await page.locator('main.aw-main').boundingBox())?.width ?? 0;
  expect(mainWidth).toBeGreaterThan(1000);
  await expect(page.locator('.aw-photo-frame img')).toBeVisible();
  await expect(page.locator('.aw-deep-aside-desktop .aw-matrix-tile')).toHaveCount(40);
  const matrixCols = await page
    .locator('.aw-deep-aside-desktop .aw-matrix-grid')
    .first()
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
  expect(matrixCols).toBe(5);

  // Audio player stays mounted across Listening items so speed preference persists from Q1 -> Q2
  const speedBtn = page.locator('.aw-wave-speed-btn');
  await expect(speedBtn).toHaveText('1×');
  await speedBtn.click();
  await expect(speedBtn).toHaveText('0.85×');
  await page.locator('input[type="radio"][value="a"]').first().check();
  await page.getByRole('button', { name: 'Câu tiếp theo', exact: true }).click();
  await expect(page.locator('.aw-wave-speed-btn')).toHaveText('0.85×');

  // Dark mode parity check: explicit warm dark canvas & text, ZERO Navy rgb(13, 28, 77) leak in shell OR dialog
  await page.evaluate(() => {
    document.documentElement.dataset.learnerTheme = 'dark';
  });
  await expect(page.locator('.aw-shell')).toHaveCSS('background-color', 'rgb(20, 18, 16)');
  await expect(page.locator('.aw-shell')).toHaveCSS('color', 'rgb(245, 241, 234)');
  const darkShellNavyLeaks = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('.aw-shell, .aw-shell *'));
    const leaks: string[] = [];
    for (const el of nodes) {
      const s = getComputedStyle(el);
      for (const prop of ['color', 'backgroundColor', 'borderTopColor'] as const) {
        if (s[prop].includes('13, 28, 77')) {
          leaks.push(`${el.tagName}.${el.className}:${prop}=${s[prop]}`);
        }
      }
    }
    return leaks;
  });
  expect(darkShellNavyLeaks).toEqual([]);
  await page.evaluate(() => {
    delete document.documentElement.dataset.learnerTheme;
  });

  // Jump to Part 5 Q21
  await page
    .locator('.aw-part-bar')
    .getByRole('button', { name: /^Part 5/ })
    .click();
  await page.getByRole('radio', { name: /commutes/ }).check();

  // Check Part 6 split-pane renders dynamic [29]..[32] markers and single-question stepper
  await page
    .locator('.aw-part-bar')
    .getByRole('button', { name: /^Part 6/ })
    .click();
  await expect(page.locator('.aw-passage-pane')).toContainText('[29]');
  await expect(page.locator('.aw-passage-pane')).toContainText('[32]');
  await expect(page.locator('.aw-questions-pane .aw-question-block')).toHaveCount(1);
  await page.locator('.aw-group-stepper').getByRole('tab', { name: 'Câu 30' }).click();
  await expect(page.locator('.aw-questions-pane .aw-question-num-pill')).toContainText('Câu 30');

  // Check Part 7 double-passage separates Văn bản 1 | Văn bản 2 tabs and renders 1 question at a time
  await page
    .locator('.aw-deep-aside-desktop')
    .getByRole('button', { name: /^Câu 36 / })
    .click();
  await expect(page.locator('.aw-passage-tabs')).toBeVisible();
  await expect(page.locator('.aw-questions-pane .aw-question-block')).toHaveCount(1);
  await page
    .locator('.aw-passage-tabs')
    .getByRole('tab', { name: /Văn bản 2/ })
    .click();
  await expect(page.locator('.aw-passage-card')).toContainText('Schedule Update');

  // Save progress explicitly
  await page.getByRole('button', { name: 'Lưu tiến độ', exact: true }).click();
  await expect(page.getByText('Đã lưu tiến độ')).toBeVisible();

  // Click submit with 38 unanswered -> verify portaled .aw-dialog has ZERO Navy rgb(13, 28, 77)
  await page
    .locator('.aw-deep-aside-desktop')
    .getByRole('button', { name: 'Nộp bài đánh giá' })
    .click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Bạn còn 38 câu chưa trả lời');

  const navyLeak = await page.evaluate(() => {
    const elements = Array.from(
      document.querySelectorAll('.aw-dialog, .aw-dialog *, .aw-dialog-overlay'),
    );
    const leaks: string[] = [];
    for (const el of elements) {
      const style = getComputedStyle(el);
      for (const prop of ['color', 'backgroundColor', 'borderTopColor'] as const) {
        if (style[prop].includes('13, 28, 77')) {
          leaks.push(`${el.tagName}.${el.className}:${prop}=${style[prop]}`);
        }
      }
    }
    return leaks;
  });
  expect(navyLeak).toEqual([]);

  // Confirm partial submit -> 2-tab Results view with 2-column Overview dashboard and unified canvas bg
  await dialog.getByRole('button', { name: 'Vẫn nộp bài' }).click();
  await expect(page.getByRole('heading', { name: 'Kết quả đánh giá', exact: true })).toBeVisible();
  await expect(page.locator('.aw-overview-grid')).toBeVisible();
  const canvasColors = await page.evaluate(() => {
    const shell = document.querySelector('.aw-shell');
    return {
      html: getComputedStyle(document.documentElement).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      shell: shell ? getComputedStyle(shell).backgroundColor : '',
    };
  });
  expect(canvasColors.html).toBe(canvasColors.shell);
  expect(canvasColors.body).toBe(canvasColors.shell);
  await expect(
    page.getByText('Ước lượng sơ bộ từ 40 câu Nghe–Đọc · Giáo viên sẽ xác nhận lại trong buổi 1–1'),
  ).toBeVisible();

  // Switch to Review & Transcript tab -> green/coral matrix + Part 2 spoken question + transcript toggle
  await page.getByRole('tab', { name: 'Xem lại đáp án & Transcript' }).click();
  await expect(
    page.locator('.aw-deep-aside-desktop .aw-matrix-tile[data-state="correct"]'),
  ).toHaveCount(2);
  await expect(
    page.locator('.aw-deep-aside-desktop .aw-matrix-tile[data-state="wrong"]'),
  ).toHaveCount(38);

  // Jump to Part 2 Q4 and toggle "Hiện dịch & transcript"
  await page
    .locator('.aw-part-bar')
    .getByRole('button', { name: /^Part 2/ })
    .click();
  await page.getByRole('button', { name: 'Hiện dịch & transcript' }).click();
  await expect(
    page.getByText('When does the quarterly budget review start?').first(),
  ).toBeVisible();
  await expect(page.getByText('Bản dịch tiếng Việt')).toBeVisible();
  await expect(page.getByText(/Câu hỏi When yêu cầu mốc thời gian/)).toBeVisible();

  // Desktop & Mobile zero horizontal overflow
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('deep assessment results surface real ai_live commentary and upgrade deterministic_fallback on retry without Navy leak', async ({
  page,
}) => {
  const deepExam = {
    bank_version: 'deep-v1',
    recommended_minutes: 25,
    total_questions: 40,
    parts: [
      { part: 1, skill: 'listening', title: 'Part 1 · Mô tả tranh', count: 2 },
      { part: 7, skill: 'reading', title: 'Part 7 · Đọc hiểu', count: 8 },
    ],
    groups: [
      {
        group_id: 'g-p1',
        part: 1,
        skill: 'listening',
        media_kind: 'photo',
        image_path: '/assessment/p1.png',
        audio_path: '/audio/sample.mp3',
        transcript: 'People are reviewing charts at a desk.',
        translation_vi: 'Mọi người đang xem biểu đồ tại bàn.',
      },
    ],
    questions: [
      {
        id: 'p1_q1',
        number: 1,
        part: 1,
        skill: 'listening',
        group_id: 'g-p1',
        cefr_band: 'A1_A2',
        prompt: 'Look at the picture.',
        audio_only_options: false,
        options: [
          { key: 'a', text: 'Reviewing charts' },
          { key: 'b', text: 'Boarding a train' },
          { key: 'c', text: 'Planting trees' },
          { key: 'd', text: 'Closing a door' },
        ],
        review: {
          user_answer: 'a',
          correct_answer: 'a',
          is_correct: true,
          explanation_vi: 'Ảnh mô tả nhóm đang xem biểu đồ.',
        },
      },
    ],
  };
  let provenance: 'deterministic_fallback' | 'ai_live' = 'deterministic_fallback';
  let generateCalls = 0;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    }
    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          mode: 'deep',
          onboarding_step: 'portrait',
          onboarding_version: 2,
          blueprint: 'deep-placement-v1',
          speaking_mode: 'unavailable',
          speaking_prompt: 'Talk about your workplace communication goals.',
          listening: null,
          deep_exam: deepExam,
          session: {
            version: 3,
            evidence_revision: 1,
            listening_answers: {},
            listening_result: null,
            responses: { p1_q1: 'a' },
            flagged_questions: [],
            diagnostic_result: {
              bank_version: 'deep-v1',
              total_correct: 28,
              total_questions: 40,
              total_percent: 70,
              listening_correct: 15,
              listening_total: 20,
              reading_correct: 13,
              reading_total: 20,
              indicative_band: 'B1',
              evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
              elapsed_seconds: 615,
              part_breakdown: [
                {
                  part: 1,
                  skill: 'listening',
                  label: 'Part 1 · Mô tả tranh',
                  correct: 2,
                  total: 2,
                  percent: 100,
                },
                {
                  part: 2,
                  skill: 'listening',
                  label: 'Part 2 · Hỏi – đáp',
                  correct: 4,
                  total: 5,
                  percent: 80,
                },
                {
                  part: 3,
                  skill: 'listening',
                  label: 'Part 3 · Hội thoại',
                  correct: 5,
                  total: 7,
                  percent: 71,
                },
                {
                  part: 4,
                  skill: 'listening',
                  label: 'Part 4 · Bài nói ngắn',
                  correct: 4,
                  total: 6,
                  percent: 67,
                },
                {
                  part: 5,
                  skill: 'reading',
                  label: 'Part 5 · Hoàn thành câu',
                  correct: 6,
                  total: 8,
                  percent: 75,
                },
                {
                  part: 6,
                  skill: 'reading',
                  label: 'Part 6 · Điền đoạn văn',
                  correct: 3,
                  total: 4,
                  percent: 75,
                },
                {
                  part: 7,
                  skill: 'reading',
                  label: 'Part 7 · Đọc hiểu',
                  correct: 4,
                  total: 8,
                  percent: 50,
                },
              ],
              cefr_breakdown: [
                { band: 'A1_A2', correct: 9, total: 10, percent: 90 },
                { band: 'B1', correct: 11, total: 14, percent: 79 },
                { band: 'B2', correct: 6, total: 11, percent: 55 },
                { band: 'C1', correct: 2, total: 5, percent: 40 },
              ],
              strengths: [1, 2],
              priority_gaps: [7],
            },
            started_at: '2026-12-04T03:00:00.000Z',
            submitted_at: '2026-12-04T03:10:15.000Z',
            consent: false,
            consent_matches_mode: false,
            can_upload: false,
            speaking_status: 'not_started',
            speaking_result: null,
          },
        },
      });
    }
    if (path === '/api/v1/student/pce/roadmap' && req.method() === 'GET') {
      const isLive = provenance === 'ai_live';
      return route.fulfill({
        json: {
          framework: {
            id: '33333333-3333-4333-8333-333333333333',
            student_id: studentUser.id,
            enrollment_id: null,
            assessment_mode: 'full',
            entry_cefr: 'B1',
            target_cefr: 'B2',
            status: 'draft_preview',
            version: isLive ? 2 : 1,
            provenance,
            learner_profile: {
              entry_cefr: 'B1',
              target_cefr: 'B2',
              skill_scores: { listening: 75, reading: 65 },
              estimated_skills: ['speaking', 'writing'],
              strengths: ['Nghe ý chính'],
              priority_gaps: [{ label: 'Đọc hiểu Part 7', severity: 'high' }],
            },
            roadmap: {
              title: 'Lộ trình Công việc B1 → B2',
              summary: 'Tăng tốc đọc hiểu tài liệu kép và phản xạ họp nhóm công sở.',
              total_weeks: 8,
              weekly_cadence: { sessions_per_week: 2 },
              milestones: [
                {
                  module_index: 1,
                  title: 'Đọc hiểu báo cáo & email kép',
                  target_cefr: 'B2',
                  focus_skills: ['reading'],
                  key_outcome: 'Xử lý nhanh email kép công sở dưới 3 phút',
                  estimated_weeks: 3,
                },
              ],
              module_outlines: [
                {
                  module_index: 1,
                  title: 'Chặng 1: Đọc hiểu báo cáo & email kép',
                  target_cefr: 'B2',
                  focus_skills: ['reading'],
                  estimated_lessons: 4,
                  learning_objectives: ['Đọc lướt tìm mốc thời gian và điều kiện'],
                },
              ],
              disclaimer: 'Lộ trình sơ bộ · Giáo viên xác nhận ở buổi học thử 1–1.',
            },
            validation_report: {
              passed: true,
              axes: {
                difficulty: { status: 'pass', notes: [] },
                accuracy: { status: 'pass', notes: [] },
                copyright: { status: 'pass', notes: [] },
                rubric: { status: 'pass', notes: [] },
              },
            },
            updated_at: '2026-12-07T08:00:00.000Z',
          },
          ai_profile_summary: isLive
            ? {
                headline: 'Công việc B1 → B2',
                assessment_commentary:
                  'AI nhận thấy bạn mạnh ở Part 1–2 (80%+) nhưng hụt tốc độ đọc hiểu Part 7 (50%). Nói và Viết sẽ được giáo viên kiểm tra trực tiếp ở buổi 1–1.',
                goals: ['Đọc nhanh tài liệu công việc'],
                barriers: ['Quá tải chi tiết ở bài đọc kép'],
                recommended_focus: 'Ưu tiên chiến lược đọc lướt Part 7 ngay chặng 1.',
                provenance: 'ai_live',
              }
            : null,
          modules: [],
          packages: [],
          notice: null,
        },
      });
    }
    if (path === '/api/v1/student/pce/roadmap/generate' && req.method() === 'POST') {
      generateCalls += 1;
      provenance = 'ai_live';
      return route.fulfill({
        status: 201,
        json: {
          framework_id: '33333333-3333-4333-8333-333333333333',
          provenance: 'ai_live',
          status: 'draft_preview',
          reused: false,
          profile_summary: null,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/student/bat-dau/danh-gia');

  const deepSummary = page.getByTestId('deep-ai-summary');
  await expect(deepSummary).toBeVisible();
  const retryBtn = deepSummary.getByRole('button', { name: 'Phân tích lại bằng AI' });
  await expect(retryBtn).toBeVisible();

  await retryBtn.click();
  await expect.poll(() => generateCalls).toBe(1);
  await expect(deepSummary).toContainText('Đã cập nhật từ bài kiểm tra');
  await expect(deepSummary).toContainText(
    'AI nhận thấy bạn mạnh ở Part 1–2 (80%+) nhưng hụt tốc độ đọc hiểu Part 7 (50%).',
  );
  await expect(deepSummary.getByRole('button', { name: 'Phân tích lại bằng AI' })).toHaveCount(0);

  const postTestRoadmap = page.getByTestId('pce-student-roadmap');
  await expect(postTestRoadmap).toBeVisible();
  await expect(postTestRoadmap.getByTestId('pce-competency-radar')).toBeVisible();
  await expect(postTestRoadmap).toContainText('Xử lý nhanh email kép công sở dưới 3 phút');

  const navyCount = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('.aw-shell, .aw-shell *'));
    return nodes.filter((el) => {
      const s = getComputedStyle(el);
      return (
        s.color.includes('13, 28, 77') ||
        s.backgroundColor.includes('13, 28, 77') ||
        s.borderTopColor.includes('13, 28, 77')
      );
    }).length;
  });
  expect(navyCount).toBe(0);
});
