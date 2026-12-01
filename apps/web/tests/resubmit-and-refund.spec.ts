import { expect, test } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const enrollmentId = '00000000-0000-4000-8000-000000000701';
const studentId = '00000000-0000-4000-8000-000000000702';
const teacherId = '00000000-0000-4000-8000-000000000703';
const courseId = '00000000-0000-4000-8000-000000000704';
const lotId = '00000000-0000-4000-8000-000000000705';
const paymentId = '00000000-0000-4000-8000-000000000706';
const refundId = '00000000-0000-4000-8000-000000000707';

function makeUser(role: 'student' | 'admin'): User {
  return {
    id: role === 'admin' ? '00000000-0000-4000-8000-000000000799' : studentId,
    email: `${role}@example.invalid`,
    display_name: role === 'admin' ? 'Admin F06' : 'HV An F06',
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

test('/bo-sung-ho-so reads hash token, clears URL hash, displays review_note and submits resubmission', async ({
  page,
}) => {
  const rawToken = 'c'.repeat(64);
  const posts: Array<{ path: string; body: unknown }> = [];
  let expired = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === '/api/v1/auth/me') {
      return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    }
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'd'.repeat(64) } });
    }
    if (path === '/api/v1/admissions/resubmit' && req.method() === 'GET') {
      if (expired) {
        return route.fulfill({
          status: 422,
          json: { code: 'RESUBMIT_TOKEN_INVALID_OR_EXPIRED' },
        });
      }
      expect(url.searchParams.get('token')).toBe(rawToken);
      return route.fulfill({
        json: {
          id: '00000000-0000-4000-8000-000000000711',
          kind: 'tutor',
          display_name: 'GV Minh F06',
          review_note: 'Vui lòng bổ sung chứng chỉ IELTS và khung giờ dạy buổi tối.',
          motivation: 'Giảng dạy tiếng Anh giao tiếp.',
          availability: 'Sáng thứ 7',
          specialties: 'Giao tiếp',
          experience_years: 2,
          profile_url: null,
          expires_at: '2026-12-09T00:00:00Z',
        },
      });
    }
    if (path === '/api/v1/admissions/resubmit' && req.method() === 'POST') {
      posts.push({ path, body: req.postDataJSON() });
      return route.fulfill({
        status: 200,
        json: {
          receipt_code: '00000000-0000-4000-8000-000000000711',
          status: 'pending',
        },
      });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto(`/bo-sung-ho-so#token=${rawToken}`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Bổ sung thông tin hồ sơ' }),
  ).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('');
  await expect(page.getByText(/chứng chỉ IELTS và khung giờ dạy buổi tối/)).toBeVisible();

  await page.getByLabel('Chuyên môn giảng dạy *').fill('IELTS Speaking & Writing');
  await page.getByLabel('Số năm kinh nghiệm *').fill('5');
  await page.getByLabel('Thời gian có thể dạy *').fill('Tối thứ 2, 4, 6 (19:00-21:00)');
  await page.getByRole('button', { name: 'Gửi lại hồ sơ', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Đã gửi lại hồ sơ bổ sung' })).toBeVisible();
  expect(posts).toEqual([
    {
      path: '/api/v1/admissions/resubmit',
      body: {
        token: rawToken,
        motivation: 'Giảng dạy tiếng Anh giao tiếp.',
        availability: 'Tối thứ 2, 4, 6 (19:00-21:00)',
        specialties: 'IELTS Speaking & Writing',
        experience_years: 5,
        profile_url: null,
      },
    },
  ]);

  expired = true;
  await page.goto('/dang-nhap');
  await page.goto(`/bo-sung-ho-so#token=${'f'.repeat(64)}`);
  await expect(page.getByRole('alert')).toContainText(
    'không hợp lệ, đã hết hạn hoặc đã được sử dụng',
  );
});

test('student refund form requires 3 bank payout inputs and admin settle modal displays recipient bank info', async ({
  page,
}) => {
  let role: 'student' | 'admin' = 'student';
  const createdPayloads: unknown[] = [];
  const refundItem = {
    id: refundId,
    enrollment_id: enrollmentId,
    requested_by: studentId,
    units: 2,
    amount_vnd: 600_000,
    reason: 'Thay đổi lịch học',
    status: 'approved' as const,
    reviewed_by: '00000000-0000-4000-8000-000000000799',
    reviewed_at: '2026-12-01T08:00:00Z',
    review_note: 'Đã duyệt',
    paid_by: null,
    paid_at: null,
    payout_reference: null,
    bank_bin: '970436',
    bank_name: 'Vietcombank',
    bank_account_number: '0123456789',
    bank_account_holder: 'NGUYEN VAN HOC VIEN',
    version: 2,
    created_at: '2026-12-01T07:00:00Z',
    allocations: [{ lot_id: lotId, payment_id: paymentId, units: 2, amount_vnd: 600_000 }],
  };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === '/api/v1/auth/me') {
      return route.fulfill({ json: makeUser(role) });
    }
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'e'.repeat(64) } });
    }
    const enrollmentObj = {
      id: enrollmentId,
      student_id: studentId,
      mentor_id: teacherId,
      course_id: courseId,
      course_title_snapshot: 'IELTS 1-1',
      package_units_snapshot: 8,
      agreed_price_vnd: 2_400_000,
      onboarding_policy_snapshot: 'flexible',
      onboarding_status: 'ready',
      status: 'active',
      version: 1,
      created_at: '2026-11-01T00:00:00Z',
      student_display_name: 'HV An F06',
      mentor_display_name: 'GV Minh F06',
      credits_available: 4,
      can_record_payment: true,
    };
    if (path === '/api/v1/enrollments') {
      return route.fulfill({
        json: {
          items: [enrollmentObj],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: enrollmentObj });
    }
    if (path === `/api/v1/students/${studentId}`) {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: 'HV An F06',
          contact: null,
          target_description: '',
          timezone: 'Asia/Ho_Chi_Minh',
          weekly_study_goal_days: 4,
          version: 1,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          totals: { available: 4, reserved: 2, consumed: 2 },
          detailed_totals: {
            available: 4,
            lesson_reserved: 0,
            refund_held: 2,
            consumed: 2,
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
          balance: { available: 4, lesson_reserved: 0, refund_held: 2, consumed: 2, refunded: 0 },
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
          amount_vnd: 1_200_000,
          credit_units: 4,
          min_credit_units: 1,
          max_credit_units: 1000,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/refund-quote`) {
      const units = Number(url.searchParams.get('units') ?? '1');
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          requested_units: units,
          max_refundable_units: 4,
          amount_vnd: units * 300_000,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 4, lesson_reserved: 0, refund_held: 2, consumed: 2, refunded: 0 },
          allocations: [
            { lot_id: lotId, payment_id: paymentId, units, amount_vnd: units * 300_000 },
          ],
        },
      });
    }
    if (path === '/api/v1/refund-requests' && req.method() === 'GET') {
      return route.fulfill({ json: { items: [refundItem], next_cursor: null } });
    }
    if (path === '/api/v1/refund-requests' && req.method() === 'POST') {
      const body = req.postDataJSON();
      createdPayloads.push(body);
      return route.fulfill({
        status: 201,
        json: {
          ...refundItem,
          status: 'pending',
          version: 1,
          ...body,
          balance: { available: 3, lesson_reserved: 0, refund_held: 3, consumed: 2, refunded: 0 },
        },
      });
    }
    if (path === `/api/v1/refund-requests/${refundId}/settlements` && req.method() === 'POST') {
      return route.fulfill({
        status: 200,
        json: {
          ...refundItem,
          status: 'paid',
          payout_reference: 'POUT-F06-001',
          version: 3,
          balance: { available: 4, lesson_reserved: 0, refund_held: 0, consumed: 2, refunded: 2 },
        },
      });
    }
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.goto(`/student/hoc-phi?ho-so=${enrollmentId}`);
  const refundsRegion = page.getByRole('region', { name: 'Hoàn tiền theo thứ tự FIFO' });
  const submitBtn = refundsRegion.getByRole('button', {
    name: 'Gửi yêu cầu hoàn tiền',
    exact: true,
  });

  await refundsRegion.getByLabel('Lý do hoàn tiền').fill('Chuyển công tác');
  await expect(submitBtn).toBeDisabled();

  await refundsRegion.getByLabel('Tên ngân hàng nhận hoàn tiền').fill('Vietcombank');
  await refundsRegion.getByLabel('Số tài khoản ngân hàng').fill('0123456789');
  await refundsRegion.getByLabel('Tên chủ tài khoản').fill('NGUYEN VAN HOC VIEN');
  await expect(submitBtn).toBeEnabled();

  await submitBtn.click();
  await expect(refundsRegion).toContainText('Đã tạo yêu cầu hoàn tiền');
  expect(createdPayloads).toEqual([
    {
      enrollment_id: enrollmentId,
      units: 1,
      reason: 'Chuyển công tác',
      bank_name: 'Vietcombank',
      bank_account_number: '0123456789',
      bank_account_holder: 'NGUYEN VAN HOC VIEN',
    },
  ]);

  // Admin settle modal displays recipient bank account info
  role = 'admin';
  await page.goto(`/admin/thanh-toan?ho-so=${enrollmentId}#hoan-tien`);
  const adminRefunds = page.getByRole('region', { name: 'Hoàn tiền theo thứ tự FIFO' });
  await expect(adminRefunds).toContainText('Vietcombank · 0123456789 · NGUYEN VAN HOC VIEN');
  await adminRefunds.getByRole('button', { name: 'Xác nhận chi trả', exact: true }).click();
  const settleDialog = page.getByRole('dialog', { name: 'Xác nhận đã chi trả hoàn tiền' });
  const bankInfoBox = settleDialog.getByTestId('refund-settle-bank-info');
  await expect(bankInfoBox).toContainText('Vietcombank');
  await expect(bankInfoBox).toContainText('0123456789');
  await expect(bankInfoBox).toContainText('NGUYEN VAN HOC VIEN');
});
