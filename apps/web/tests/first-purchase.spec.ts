import { expect, test } from '@playwright/test';
import type { Enrollment, Output, User } from '../src/api';

test('retired /student/mua-buoi-dau redirects unenrolled learner to standalone /student/de-xuat/khoa-hoc, unlocks LearnerShell on checkout, and stays gated on /student/tu-luyen until paid', async ({
  page,
}) => {
  const createdAt = '2026-11-20T00:00:00Z';
  const courseId = '00000000-0000-4000-8000-000000000011';
  const teacherId = '00000000-0000-4000-8000-000000000012';
  const enrollmentId = '00000000-0000-4000-8000-000000000013';
  const requestId = '00000000-0000-4000-8000-000000000014';
  const user: User = {
    id: '00000000-0000-4000-8000-000000000010',
    display_name: 'Linh',
    email: 'learner@example.invalid',
    status: 'active',
    roles: ['student'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: createdAt,
  };
  const enrollment: Enrollment = {
    id: enrollmentId,
    student_id: user.id,
    mentor_id: teacherId,
    course_id: courseId,
    course_title_snapshot: 'Tiếng Anh giao tiếp',
    package_units_snapshot: 6,
    agreed_price_vnd: 600000,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: createdAt,
  };
  type State = Output<'/api/v1/student/enrollment-request'>;
  let purchase: State = { course_id: courseId, request: null };
  let firstPurchaseTeacherRequests = 0;
  const pageOf = (items: unknown[]) => ({ items, next_cursor: null });
  const emptyBalance = {
    available: 0,
    lesson_reserved: 0,
    refund_held: 0,
    consumed: 0,
    refunded: 0,
  };
  const tomorrow = Date.now() + 86_400_000;
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname) {
      case '/api/v1/auth/me':
        return route.fulfill({ json: user });
      case '/api/v1/auth/csrf':
        return route.fulfill({ json: { csrf_token: 'test-fixture' } });
      case '/api/v1/student/first-conversation':
        return route.fulfill({ json: { available: false } });
      case '/api/v1/student/catalog':
        return route.fulfill({
          json: {
            trial_used: true,
            items: [
              {
                id: courseId,
                code: 'COMM-6',
                title: 'Tiếng Anh giao tiếp',
                description: 'Luyện giao tiếp và thuyết trình 1–1.',
                cefr_from: 'A2',
                cefr_to: 'B1',
                package_units: 6,
                lesson_duration_minutes: 60,
                price_vnd: 600000,
                onboarding_policy: 'flexible',
                syllabus_json: [{ title: 'Giao tiếp thực chiến', lessons_count: 6 }],
                active: true,
                version: 1,
                created_at: createdAt,
                is_trial_eligible: false,
                already_enrolled: purchase.request?.status === 'approved',
                active_enrollment_id: purchase.request?.status === 'approved' ? enrollmentId : null,
              },
            ],
          },
        });
      case '/api/v1/student/pce/roadmap':
        return route.fulfill({
          json: { framework: null, modules: [], packages: [], notice: null },
        });
      case '/api/v1/student/enrollment-request':
        if (route.request().method() === 'POST') {
          expect(route.request().postDataJSON()).toEqual({
            course_id: courseId,
            mentor_id: teacherId,
            request_kind: 'standard',
          });
          const row = {
            id: requestId,
            student_id: user.id,
            student_name: user.display_name,
            course_id: courseId,
            course_name: 'Tiếng Anh giao tiếp',
            mentor_id: teacherId,
            mentor_name: 'An',
            request_kind: 'standard' as const,
            status: 'approved' as const,
            enrollment_id: enrollmentId,
            reason: null,
            version: 2,
            created_at: createdAt,
          };
          purchase = { ...purchase, request: row, paid: false };
          return route.fulfill({ status: 201, json: row });
        }
        return route.fulfill({ json: purchase });
      case '/api/v1/courses':
        return route.fulfill({
          json: pageOf([
            { id: courseId, title: 'Tiếng Anh giao tiếp', package_units: 6, price_vnd: 600000 },
          ]),
        });
      case '/api/v1/enrollments':
        return route.fulfill({
          json: pageOf(purchase.request?.status === 'approved' ? [enrollment] : []),
        });
      case '/api/v1/enrollments/' + enrollmentId:
        return route.fulfill({ json: enrollment });
      case '/api/v1/enrollments/' + enrollmentId + '/payment-order-quote':
        return route.fulfill({
          json: {
            available: true,
            blocked_code: null,
            credit_units: 6,
            amount_vnd: 600000,
            min_credit_units: 1,
            max_credit_units: 1000,
            can_choose_credit_units: true,
            qr_valid_minutes: 30,
          },
        });
      case '/api/v1/enrollments/' + enrollmentId + '/credit-ledger':
        return route.fulfill({
          json: { ...pageOf([]), totals: { available: 0, reserved: 0, consumed: 0 } },
        });
      case '/api/v1/enrollments/' + enrollmentId + '/credit-lots':
        return route.fulfill({
          json: {
            enrollment_id: enrollmentId,
            legacy_blocked: false,
            blocking_payment_ids: [],
            balance: emptyBalance,
            lots: [],
          },
        });
      case '/api/v1/enrollments/' + enrollmentId + '/refund-quote':
        return route.fulfill({
          json: {
            enrollment_id: enrollmentId,
            requested_units: 1,
            max_refundable_units: 0,
            amount_vnd: 0,
            legacy_blocked: false,
            blocking_payment_ids: [],
            balance: emptyBalance,
            allocations: [],
          },
        });
      case '/api/v1/teachers':
        if (url.searchParams.get('first_purchase') === 'true') firstPurchaseTeacherRequests += 1;
        return route.fulfill({
          json: pageOf([
            { id: teacherId, display_name: 'An', bio: 'Luyện giao tiếp và thuyết trình' },
          ]),
        });
      case '/api/v1/lesson-slots':
        return route.fulfill({
          json: [
            {
              availability_id: teacherId,
              teacher_id: teacherId,
              starts_at: new Date(tomorrow).toISOString(),
              ends_at: new Date(tomorrow + 3_600_000).toISOString(),
            },
          ],
        });
      default:
        return route.fulfill({ json: pageOf([]) });
    }
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/student/mua-buoi-dau');
  await expect(page).toHaveURL(/\/student\/de-xuat\/khoa-hoc$/);
  await expect(page.getByTestId('student-pre-enrollment-shell')).toBeVisible();
  await expect(page.locator('[data-workspace-shell="learner"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Đăng ký học' }).click();
  const dialog = page.getByRole('dialog');
  const teacherSelect = dialog.getByLabel('Giáo viên phụ trách');
  await expect(teacherSelect).toHaveValue(teacherId);
  expect(firstPurchaseTeacherRequests).toBeGreaterThan(0);
  await teacherSelect.selectOption('');
  await expect(dialog.getByRole('button', { name: 'Xác nhận và thanh toán' })).toBeDisabled();
  await teacherSelect.selectOption(teacherId);
  await expect(dialog.getByText('Luyện giao tiếp và thuyết trình')).toBeVisible();
  await expect(dialog.getByText(/6 buổi, 600\.000/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Xác nhận và thanh toán' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Xác nhận và thanh toán' }).click();

  await expect(page).toHaveURL('/student/hoc-phi?ho-so=' + enrollmentId);
  await expect(page.locator('[data-workspace-shell="learner"]')).toBeVisible();
  await expect(page).toHaveTitle('Học viên · FluentDuo');
  await expect(page.getByTestId('student-pre-enrollment-shell')).toHaveCount(0);
  await expect(page.getByText(/Giáo viên phụ trách An/)).toBeVisible();
  await expect(page.getByText(/600\.000/)).toBeVisible();
  await expect(page.getByText('Mã có hiệu lực 30 phút kể từ lúc tạo.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tạo mã VietQR thanh toán' })).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Đặt buổi học đầu' })).toHaveCount(0);

  purchase = { ...purchase, paid: false };
  await page.goto('/student/tu-luyen?ho-so=' + enrollmentId);
  await expect(
    page.getByText('Thanh toán gói học đầu tiên để bắt đầu tự luyện với AI.'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Xem học phí và thanh toán' })).toHaveAttribute(
    'href',
    '/student/hoc-phi?ho-so=' + enrollmentId,
  );
});
