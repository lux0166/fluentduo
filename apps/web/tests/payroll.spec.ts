import { expect, test } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const adminId = '00000000-0000-4000-8000-000000000801';
const teacherId = '00000000-0000-4000-8000-000000000802';
const runId = '00000000-0000-4000-8000-000000000811';
const itemId = '00000000-0000-4000-8000-000000000812';
const enrollmentId = '00000000-0000-4000-8000-000000000813';
const lessonId = '00000000-0000-4000-8000-000000000814';

function makeUser(role: 'admin' | 'teacher'): User {
  return {
    id: role === 'admin' ? adminId : teacherId,
    email: `${role}-payroll@example.invalid`,
    display_name: role === 'admin' ? 'Admin Payroll' : 'GV Minh F05',
    roles: [role],
    permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
    admin_roles:
      role === 'admin'
        ? [{ id: '00000000-0000-4000-a000-000000000001', slug: 'super_admin', name: 'Super Admin' }]
        : [],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
}

test('admin runs full payroll cycle (draft -> adjust -> approve -> settle -> csv) and teacher views payslips & updates payout account', async ({
  page,
}) => {
  let role: 'admin' | 'teacher' = 'admin';
  let runState: {
    id: string;
    period_month: string;
    status: 'draft' | 'approved' | 'paid';
    no_show_pay_ratio: number;
    late_cancel_pay_ratio: number;
    total_payout_vnd: number;
    approved_by: string | null;
    approved_at: string | null;
    paid_at: string | null;
    version: number;
    created_at: string;
    item_count: number;
    paid_item_count: number;
  } | null = null;

  let itemState = {
    id: itemId,
    run_id: runId,
    teacher_id: teacherId,
    teacher_display_name: 'GV Minh F05',
    teacher_status: 'blocked',
    completed_lessons: 4,
    student_noshow_lessons: 1,
    late_cancel_lessons: 0,
    taught_hours: 4,
    hourly_rate_snapshot_vnd: 300_000,
    base_payout_vnd: 1_200_000,
    noshow_payout_vnd: 150_000,
    bonus_vnd: 0,
    deduction_vnd: 0,
    adjustment_note: null as string | null,
    final_payout_vnd: 1_350_000,
    payout_status: 'pending' as 'pending' | 'paid',
    payout_reference: null as string | null,
    paid_at: null as string | null,
    version: 1,
    bank_bin: '970436',
    bank_name: 'Vietcombank',
    bank_account_number: '0123456789',
    bank_account_holder: 'NGUYEN VAN MINH',
  };

  let payoutAccount: {
    user_id: string;
    bank_bin: string | null;
    bank_name: string;
    bank_account_number: string;
    bank_account_holder: string;
    version: number;
  } = {
    user_id: teacherId,
    bank_bin: '970436',
    bank_name: 'Vietcombank',
    bank_account_number: '0123456789',
    bank_account_holder: 'NGUYEN VAN MINH',
    version: 1,
  };

  let csvRequested = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') {
      return route.fulfill({ json: makeUser(role) });
    }
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'a'.repeat(64) } });
    }
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/notifications/preferences') {
      return route.fulfill({
        json: {
          user_id: role === 'admin' ? adminId : teacherId,
          email_booking_enabled: true,
          email_billing_enabled: true,
          email_learning_enabled: true,
          email_marketing_enabled: false,
          version: 1,
          updated_at: null,
        },
      });
    }
    if (path === '/api/v1/auth/sessions') {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === '/api/v1/admin/dashboard') {
      return route.fulfill({
        json: {
          as_of: '2026-12-01T00:00:00Z',
          today: '2026-12-01',
          from: '2026-12-01',
          to: '2026-12-01',
          from_instant: '2026-11-30T17:00:00Z',
          to_exclusive: '2026-12-01T17:00:00Z',
          counts: {
            active_students: 1,
            active_teachers: 1,
            active_enrollments: 1,
            active_courses: 1,
          },
          receipts: { amount_vnd: 0, count: 0 },
          refunds: { amount_vnd: 0, count: 0 },
          previous_period: {
            from: '2026-11-30',
            to: '2026-11-30',
            receipts: { amount_vnd: 0, count: 0 },
            refunds: { amount_vnd: 0, count: 0 },
          },
          lessons_summary: { completed: 0, scheduled: 0, no_show: 0, cancelled: 0 },
          series: [],
          bank_exceptions: 0,
          pending_refunds: { count: 0, items: [] },
          lessons_today: { count: 0, items: [] },
          pending_payments: { count: 0, items: [] },
          admissions: { pending: 0, needs_information: 0 },
          overdue_lessons: { count: 0, items: [] },
          low_credits: { count: 0, items: [] },
        },
      });
    }
    if (path === '/api/v1/admin/payroll/teaching-summary') {
      return route.fulfill({
        json: {
          month: url.searchParams.get('month') ?? '2026-11',
          timezone: 'Asia/Ho_Chi_Minh',
          items: [
            {
              teacher_id: teacherId,
              display_name: 'GV Minh F05',
              completed_lessons: 4,
              taught_hours: 4,
              hourly_rate_vnd: 300_000,
              estimated_payout_vnd: 1_200_000,
            },
          ],
        },
      });
    }
    if (path === '/api/v1/admin/payroll/runs' && req.method() === 'GET') {
      return route.fulfill({
        json: { items: runState ? [runState] : [], next_cursor: null },
      });
    }
    if (path === '/api/v1/admin/payroll/runs' && req.method() === 'POST') {
      const body = req.postDataJSON() as {
        period_month: string;
        no_show_pay_ratio: number;
        late_cancel_pay_ratio: number;
      };
      runState = {
        id: runId,
        period_month: body.period_month,
        status: 'draft',
        no_show_pay_ratio: body.no_show_pay_ratio,
        late_cancel_pay_ratio: body.late_cancel_pay_ratio,
        total_payout_vnd: itemState.final_payout_vnd,
        approved_by: null,
        approved_at: null,
        paid_at: null,
        version: 1,
        created_at: '2026-12-01T00:00:00Z',
        item_count: 1,
        paid_item_count: 0,
      };
      return route.fulfill({ status: 201, json: { ...runState, items: [itemState] } });
    }
    if (path === `/api/v1/admin/payroll/runs/${runId}` && req.method() === 'GET') {
      if (!runState) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
      return route.fulfill({ json: { ...runState, items: [itemState] } });
    }
    if (path === `/api/v1/admin/payroll/items/${itemId}` && req.method() === 'PATCH') {
      const body = req.postDataJSON() as {
        bonus_vnd?: number;
        deduction_vnd?: number;
        adjustment_note?: string | null;
      };
      const bonus = body.bonus_vnd ?? itemState.bonus_vnd;
      const deduction = body.deduction_vnd ?? itemState.deduction_vnd;
      const finalPayout = Math.max(
        0,
        itemState.base_payout_vnd + itemState.noshow_payout_vnd + bonus - deduction,
      );
      itemState = {
        ...itemState,
        bonus_vnd: bonus,
        deduction_vnd: deduction,
        adjustment_note: body.adjustment_note ?? null,
        final_payout_vnd: finalPayout,
        version: itemState.version + 1,
      };
      if (runState) {
        runState = { ...runState, total_payout_vnd: finalPayout };
      }
      return route.fulfill({ json: itemState });
    }
    if (path === `/api/v1/admin/payroll/runs/${runId}/approve` && req.method() === 'POST') {
      if (!runState) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
      runState = {
        ...runState,
        status: 'approved',
        approved_by: adminId,
        approved_at: '2026-12-01T08:00:00Z',
        version: runState.version + 1,
      };
      return route.fulfill({ json: { ...runState, items: [itemState] } });
    }
    if (path === `/api/v1/admin/payroll/items/${itemId}/settle` && req.method() === 'POST') {
      const body = req.postDataJSON() as { payout_reference: string };
      itemState = {
        ...itemState,
        payout_status: 'paid',
        payout_reference: body.payout_reference,
        paid_at: '2026-12-01T09:00:00Z',
        version: itemState.version + 1,
      };
      if (runState) {
        runState = {
          ...runState,
          status: 'paid',
          paid_at: '2026-12-01T09:00:00Z',
          paid_item_count: 1,
          version: runState.version + 1,
        };
      }
      return route.fulfill({ json: { ...itemState, run_status: 'paid' } });
    }
    if (path === `/api/v1/admin/payroll/runs/${runId}/export.csv`) {
      csvRequested = true;
      return route.fulfill({
        status: 200,
        contentType: 'text/csv; charset=utf-8',
        body: '\uFEFFperiod_month,teacher_display_name\r\n2026-11,GV Minh F05',
      });
    }

    // Teacher endpoints
    if (path === '/api/v1/teacher/roster') {
      return route.fulfill({ json: { as_of: '2026-12-01T00:00:00Z', items: [] } });
    }
    if (path === '/api/v1/teacher/payslips') {
      return route.fulfill({
        json: {
          items:
            runState && runState.status !== 'draft'
              ? [
                  {
                    run_id: runId,
                    item_id: itemId,
                    period_month: runState.period_month,
                    run_status: runState.status,
                    no_show_pay_ratio: runState.no_show_pay_ratio,
                    late_cancel_pay_ratio: runState.late_cancel_pay_ratio,
                    completed_lessons: itemState.completed_lessons,
                    student_noshow_lessons: itemState.student_noshow_lessons,
                    late_cancel_lessons: itemState.late_cancel_lessons,
                    taught_hours: itemState.taught_hours,
                    hourly_rate_snapshot_vnd: itemState.hourly_rate_snapshot_vnd,
                    base_payout_vnd: itemState.base_payout_vnd,
                    noshow_payout_vnd: itemState.noshow_payout_vnd,
                    bonus_vnd: itemState.bonus_vnd,
                    deduction_vnd: itemState.deduction_vnd,
                    adjustment_note: itemState.adjustment_note,
                    final_payout_vnd: itemState.final_payout_vnd,
                    payout_status: itemState.payout_status,
                    payout_reference: itemState.payout_reference,
                    paid_at: itemState.paid_at,
                    approved_at: runState.approved_at,
                  },
                ]
              : [],
        },
      });
    }
    if (path === `/api/v1/teacher/payslips/${runId}`) {
      if (!runState || runState.status === 'draft') {
        return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
      }
      return route.fulfill({
        json: {
          run_id: runId,
          item_id: itemId,
          period_month: runState.period_month,
          run_status: runState.status,
          no_show_pay_ratio: runState.no_show_pay_ratio,
          late_cancel_pay_ratio: runState.late_cancel_pay_ratio,
          completed_lessons: itemState.completed_lessons,
          student_noshow_lessons: itemState.student_noshow_lessons,
          late_cancel_lessons: itemState.late_cancel_lessons,
          taught_hours: itemState.taught_hours,
          hourly_rate_snapshot_vnd: itemState.hourly_rate_snapshot_vnd,
          base_payout_vnd: itemState.base_payout_vnd,
          noshow_payout_vnd: itemState.noshow_payout_vnd,
          bonus_vnd: itemState.bonus_vnd,
          deduction_vnd: itemState.deduction_vnd,
          adjustment_note: itemState.adjustment_note,
          final_payout_vnd: itemState.final_payout_vnd,
          payout_status: itemState.payout_status,
          payout_reference: itemState.payout_reference,
          paid_at: itemState.paid_at,
          approved_at: runState.approved_at,
          bank_bin: payoutAccount.bank_bin,
          bank_name: payoutAccount.bank_name,
          bank_account_number: payoutAccount.bank_account_number,
          bank_account_holder: payoutAccount.bank_account_holder,
          lessons: [
            {
              lesson_id: lessonId,
              enrollment_id: enrollmentId,
              student_display_name: 'HV An F05',
              course_title: 'IELTS 1-1',
              starts_at: '2026-11-10T02:00:00Z',
              ends_at: '2026-11-10T03:00:00Z',
              status: 'completed',
              cancellation_policy: null,
              duration_hours: 1,
              payout_category: 'completed',
              payout_vnd: 300_000,
            },
          ],
        },
      });
    }
    if (path === '/api/v1/teachers/me/profile') {
      return route.fulfill({
        json: {
          user_id: teacherId,
          display_name: 'GV Minh F05',
          bio: 'IELTS Mentor',
          timezone: 'Asia/Ho_Chi_Minh',
          default_meeting_url: null,
          version: 1,
        },
      });
    }
    if (path === '/api/v1/teachers/me/payout-account' && req.method() === 'GET') {
      return route.fulfill({ json: payoutAccount });
    }
    if (path === '/api/v1/teachers/me/payout-account' && req.method() === 'PATCH') {
      const body = req.postDataJSON() as {
        bank_bin: string | null;
        bank_name: string;
        bank_account_number: string;
        bank_account_holder: string;
      };
      payoutAccount = {
        ...payoutAccount,
        bank_bin: body.bank_bin,
        bank_name: body.bank_name,
        bank_account_number: body.bank_account_number,
        bank_account_holder: body.bank_account_holder,
        version: payoutAccount.version + 1,
      };
      return route.fulfill({ json: payoutAccount });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });

  // 1. Admin navigates via sidebar link "Thù lao giảng viên"
  await page.goto('/admin');
  await page.getByRole('link', { name: 'Thù lao giảng viên' }).click();
  await expect(page).toHaveURL(/\/admin\/thanh-toan\/cong-giang-vien/);

  // Create draft run for 2026-11
  await page.locator('#admin-payroll-month').fill('2026-11');
  await page.getByRole('button', { name: 'Tạo / Tính lại nháp' }).click();
  await expect(page.getByText('Chi tiết kỳ lương 2026-11')).toBeVisible();
  await expect(page.getByText('Đã khóa', { exact: true })).toBeVisible();

  // Adjust bonus +100,000 VND
  await page.getByRole('button', { name: 'Điều chỉnh' }).click();
  await page.locator('#payroll-bonus-input').fill('100000');
  await page.locator('#payroll-note-input').fill('Thưởng chuyên cần');
  await page.getByRole('button', { name: 'Lưu điều chỉnh' }).click();
  await expect(page.getByText('1.450.000').first()).toBeVisible();

  // Approve run
  await page.getByRole('button', { name: 'Phê duyệt kỳ lương' }).click();
  await expect(page.getByText('Đã duyệt').first()).toBeVisible();

  // Settle item with bank info display
  await page.getByRole('button', { name: 'Chi trả', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('NGUYEN VAN MINH')).toBeVisible();
  await page.locator('#payroll-settle-ref').fill('VCB-202612-001');
  await page.getByRole('button', { name: 'Xác nhận đã chi trả' }).click();
  await expect(page.getByText('VCB-202612-001')).toBeVisible();

  // Export CSV
  await page.getByRole('button', { name: 'Xuất CSV' }).click();
  await expect.poll(() => csvRequested).toBe(true);

  // 2. Teacher visits /teacher/thu-nhap & /teacher/thong-tin
  role = 'teacher';
  await page.goto('/teacher/thu-nhap');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Thu nhập & Phiếu lương' }),
  ).toBeVisible();
  await expect(page.getByText('Phiếu lương tháng 2026-11')).toBeVisible();
  await expect(page.getByText('HV An F05')).toBeVisible();

  await page.goto('/teacher/thong-tin');
  await expect(page.getByRole('heading', { name: 'Tài khoản ngân hàng nhận lương' })).toBeVisible();
  await page.locator('#payout-bank-name').fill('Techcombank');
  await page.locator('#payout-account-number').fill('190012345678');
  await page.locator('#payout-account-holder').fill('NGUYEN MINH TECH');
  await page.getByRole('button', { name: 'Lưu tài khoản nhận lương' }).click();
  await expect(page.getByText('Đã lưu tài khoản ngân hàng nhận lương.')).toBeVisible();
});
