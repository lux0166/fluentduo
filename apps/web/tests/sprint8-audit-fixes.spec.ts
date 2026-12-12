import { expect, test } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const adminId = '00000000-0000-4000-8000-000000000001';
const teacherId = '00000000-0000-4000-8000-000000000002';
const studentId = '00000000-0000-4000-8000-000000000003';
const enrollmentId = '00000000-0000-4000-8000-000000000010';
const orderId = '00000000-0000-4000-8000-000000000201';

function makeUser(role: 'admin' | 'student'): User {
  return {
    id: role === 'admin' ? adminId : studentId,
    email: `${role}@example.invalid`,
    display_name: role === 'admin' ? 'Admin S8' : 'HV An S8',
    roles: [role],
    permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
    admin_roles:
      role === 'admin'
        ? [{ id: '00000000-0000-4000-8000-000000000099', slug: 'super_admin', name: 'Super Admin' }]
        : [],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
}

test('admin visiting /admin/chat-luong?tab=feedback activates Hộp thư phản hồi and invalid tab falls back to Theo giảng viên', async ({
  page,
}) => {
  const admin = makeUser('admin');
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: admin });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/users') {
      return route.fulfill({
        json: {
          items: [
            {
              id: teacherId,
              email: 'gv@example.invalid',
              display_name: 'GV Minh S8',
              roles: ['teacher'],
              status: 'active',
              must_change_password: false,
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/reports/teaching-quality/feedback') {
      return route.fulfill({
        json: {
          items: [
            {
              lesson_id: '00000000-0000-4000-8000-000000000301',
              teacher_id: teacherId,
              teacher_name: 'GV Minh S8',
              student_id: studentId,
              student_name: 'HV An S8',
              satisfaction: 2,
              content_fit: 4,
              comment: 'Cần sửa câu điều kiện rõ hơn.',
              created_at: '2026-12-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/admin/chat-luong?tab=feedback');
  await expect(page.getByRole('tab', { name: 'Hộp thư phản hồi' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText('Cần sửa câu điều kiện rõ hơn.')).toBeVisible();

  await page.goto('/admin/chat-luong?tab=unknown-alias');
  await expect(page.getByRole('tab', { name: 'Theo giảng viên' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('student visiting /student/thong-tin redirects to /student/ho-so without 404 fallback', async ({
  page,
}) => {
  const student = makeUser('student');
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: student });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: '00000000-0000-4000-8000-000000000030',
              course_title_snapshot: 'Giao tiếp 1-1',
              package_units_snapshot: 6,
              agreed_price_vnd: 1800000,
              onboarding_policy_snapshot: 'flexible',
              onboarding_status: 'not_applicable',
              status: 'active',
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/students/${studentId}`) {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: 'HV An S8',
          contact: '0900000000',
          target_description: 'Giao tiếp công việc',
          cefr_target: 'B2',
          target_deadline: '2027-06-30',
          preferred_skills: ['speaking', 'listening'],
          timezone: 'Asia/Ho_Chi_Minh',
          weekly_study_goal_days: 4,
          version: 1,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/student/thong-tin');
  await expect(page).toHaveURL(/\/student\/ho-so$/);
  await expect(page.getByText('Không tìm thấy trang này.')).toHaveCount(0);
  await expect(page.getByText('Trình độ CEFR mục tiêu')).toBeVisible();
});

test('student billing hides demo card checkout UI and displays real VietQR transfer info', async ({
  page,
}) => {
  const student = makeUser('student');
  const enrollment = {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
    course_id: '00000000-0000-4000-8000-000000000030',
    course_title_snapshot: 'Giao tiếp 1-1',
    package_units_snapshot: 6,
    agreed_price_vnd: 1800000,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: '2026-10-01T00:00:00Z',
    student_display_name: 'HV An S8',
    mentor_display_name: 'GV Minh S8',
    credits_available: 0,
  };
  const pendingOrder = {
    id: orderId,
    enrollment_id: enrollmentId,
    created_by: studentId,
    provider: 'vietqr_sepay',
    gateway_provider: 'vietqr_sepay',
    checkout_url: null,
    voucher_code: null,
    discount_vnd: 0,
    order_code: 'FDS8DEMO01',
    bank_bin: '970422',
    account_number: '0000123456789',
    account_name: 'FLUENTDUO',
    amount_vnd: 600000,
    credit_units: 2,
    status: 'pending',
    can_cancel: true,
    sandbox_checkout_available: true,
    payment_id: null,
    qr_payload:
      '00020101021238570010A00000072701270006970422011300001234567890208QRIBFTTA530370454066000005802VN62170813FDS8DEMO0163041A2B',
    transfer_content: 'FDS8DEMO01',
    expires_at: '2027-01-01T00:00:00Z',
    paid_at: null,
    cancelled_at: null,
    version: 1,
    created_at: '2026-12-01T00:00:00Z',
  };

  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: student });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: enrollment });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          totals: { available: 0, reserved: 0, consumed: 0 },
          detailed_totals: {
            available: 0,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
          },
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
          balance: { available: 0, lesson_reserved: 0, refund_held: 0, consumed: 0, refunded: 0 },
          lots: [],
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/payment-order-quote`) {
      return route.fulfill({
        json: {
          available: true,
          can_choose_credit_units: true,
          blocked_code: null,
          amount_vnd: 600000,
          credit_units: 2,
          min_credit_units: 1,
          max_credit_units: 1000,
        },
      });
    }
    if (path === '/api/v1/payment-orders') {
      return route.fulfill({ json: { items: [pendingOrder], next_cursor: null } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/student/hoc-phi?ho-so=${enrollmentId}`);
  await expect(page.getByTestId('vietqr-card')).toContainText('FDS8DEMO01');
  await expect(page.getByTestId('demo-card-checkout')).toHaveCount(0);
  await expect(page.getByTestId('demo-cvv-hint')).toHaveCount(0);
});
