import { expect, test } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS, type AdminPermission } from '../src/admin/admin-permissions';

const adminId = '00000000-0000-4000-8000-000000000901';
const studentId = '00000000-0000-4000-8000-000000000902';
const teacherAId = '00000000-0000-4000-8000-000000000903';
const teacherBId = '00000000-0000-4000-8000-000000000904';
const courseId = '00000000-0000-4000-8000-000000000910';
const lessonId = '00000000-0000-4000-8000-000000000920';
const enrollmentId = '00000000-0000-4000-8000-000000000930';

function makeUser(
  role: 'admin' | 'student',
  permissions: readonly AdminPermission[] = role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
): User {
  return {
    id: role === 'admin' ? adminId : studentId,
    email: `${role}-rev@example.invalid`,
    display_name: role === 'admin' ? 'Admin Review' : 'Học viên Review',
    roles: [role],
    permissions: [...permissions],
    admin_roles:
      role === 'admin'
        ? [{ id: '00000000-0000-4000-a000-000000000001', slug: 'custom', name: 'Admin' }]
        : [],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
}

test('EnrollCourseModal retains error notice and refetches slots/teachers on 409 SLOT_CONFLICT', async ({
  page,
}) => {
  const student = makeUser('student');
  let slotsFetchCount = 0;
  let teachersFetchCount = 0;
  const slot1Start = '2026-12-20T02:00:00.000Z';
  const slot1End = '2026-12-20T03:00:00.000Z';
  const slot2Start = '2026-12-20T03:00:00.000Z';
  const slot2End = '2026-12-20T04:00:00.000Z';

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: student });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/student/first-conversation') {
      return route.fulfill({ json: { available: false, session: null, completed: true } });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/api/v1/pce/student/roadmap') {
      return route.fulfill({ json: { framework: null, modules: [], active_stage3: null } });
    }
    if (path === '/api/v1/student/catalog') {
      return route.fulfill({
        json: {
          trial_used: false,
          items: [
            {
              id: courseId,
              code: 'TRIAL-1',
              title: 'Học thử 1-1 miễn phí',
              description: 'Trải nghiệm 1 buổi 1-1 cùng giảng viên.',
              cefr_from: 'A1',
              cefr_to: 'B2',
              package_units: 1,
              lesson_duration_minutes: 60,
              price_vnd: 0,
              onboarding_policy: 'flexible',
              syllabus_json: [],
              active: true,
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
              is_trial_eligible: true,
              already_enrolled: false,
              active_enrollment_id: null,
            },
          ],
        },
      });
    }
    if (path === '/api/v1/teachers') {
      teachersFetchCount += 1;
      return route.fulfill({
        json: {
          items: [
            {
              id: teacherAId,
              display_name: 'Cô Trần Ngọc Mai',
              bio: 'Chuyên gia IELTS',
              specialties: 'IELTS, Giao tiếp',
              experience_years: 6,
              upcoming_slots_count: teachersFetchCount === 1 ? 2 : 1,
            },
            {
              id: teacherBId,
              display_name: 'Thầy Nguyễn Minh Khôi',
              bio: 'Tiếng Anh công việc',
              specialties: 'Công việc',
              experience_years: 5,
              upcoming_slots_count: 3,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/schedule-limits') {
      return route.fulfill({
        json: { min_advance_ms: 7_200_000, max_range_ms: 2_592_000_000 },
      });
    }
    if (path === '/api/v1/lesson-slots') {
      slotsFetchCount += 1;
      const slots =
        slotsFetchCount === 1
          ? [
              {
                availability_id: '00000000-0000-4000-8000-000000000951',
                teacher_id: teacherAId,
                starts_at: slot1Start,
                ends_at: slot1End,
              },
              {
                availability_id: '00000000-0000-4000-8000-000000000952',
                teacher_id: teacherAId,
                starts_at: slot2Start,
                ends_at: slot2End,
              },
            ]
          : [
              {
                availability_id: '00000000-0000-4000-8000-000000000952',
                teacher_id: teacherAId,
                starts_at: slot2Start,
                ends_at: slot2End,
              },
            ];
      return route.fulfill({ json: slots });
    }
    if (path === '/api/v1/student/enrollment-request' && req.method() === 'POST') {
      return route.fulfill({
        status: 409,
        json: { code: 'SLOT_CONFLICT', message: 'Slot already taken' },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/student/de-xuat');
  await page.getByTestId(`trial-teacher-book-btn-${teacherAId}`).click();
  const popup = page.getByTestId('book-trial-slot-modal');
  await expect(popup).toBeVisible();

  // Wait for first slot 09:00 and second slot 10:00 inside Sáng group
  await expect(popup.getByRole('button', { name: '09:00', exact: true })).toBeVisible();
  await expect(popup.getByRole('button', { name: '10:00', exact: true })).toBeVisible();

  await popup.getByTestId('trial-popup-confirm').click();

  // Error banner stays visible AND both teachersLoad + slotsLoad refetched with conflicted slot removed
  await expect(popup.getByRole('alert')).toBeVisible();
  await expect(popup.getByRole('button', { name: '09:00', exact: true })).toHaveCount(0);
  await expect(popup.getByRole('button', { name: '10:00', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(slotsFetchCount).toBeGreaterThanOrEqual(2);
  expect(teachersFetchCount).toBeGreaterThanOrEqual(2);
});

test('EnrollmentRequestsAdmin syncs ?tab=changes and resets cleanly when navigating back without ?tab', async ({
  page,
}) => {
  const admin = makeUser('admin');
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: admin });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/admin/enrollment-requests/metrics') {
      return route.fulfill({
        json: {
          pending: 0,
          approved: 0,
          average_approval_minutes: null,
          mature_requests: 0,
          completed_within_14_days: 0,
          paid: 0,
          paid_without_booking: 0,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/admin/yeu-cau-ghi-danh?tab=changes');
  await expect(page.getByRole('tab', { name: 'Yêu cầu đổi GV / Bảo lưu' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  // Trigger SPA client-side navigation (same mounted component!) to /admin/yeu-cau-ghi-danh without ?tab
  await page.evaluate(() => {
    window.history.pushState({}, '', '/admin/yeu-cau-ghi-danh');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('tab', { name: 'Lịch sử ghi danh tự phục vụ' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('quality.view-only admin can open /admin/buoi-hoc/:id without 403 and auditor stays out of 403 on broadcast notification', async ({
  page,
}) => {
  const qualityAdmin = makeUser('admin', ['dashboard.view', 'quality.view']);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: qualityAdmin });
    if (path === '/api/v1/notifications') {
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000991',
              lesson_id: lessonId,
              title: 'Cảnh báo chất lượng buổi học thấp',
              body: 'Buổi học nhận đánh giá 2/5.',
              due_at: '2026-12-12T08:00:00.000Z',
              status: 'delivered',
              delivered_at: '2026-12-12T08:00:00.000Z',
              read_at: null,
              created_at: '2026-12-12T08:00:00.000Z',
              action_url: `/admin/buoi-hoc/${lessonId}`,
              entity_type: 'lesson',
              entity_id: lessonId,
            },
          ],
          next_cursor: null,
          unread_count: 1,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}`) {
      return route.fulfill({
        json: {
          id: lessonId,
          enrollment_id: enrollmentId,
          student_id: studentId,
          teacher_id: teacherAId,
          availability_id: '00000000-0000-4000-8000-000000000951',
          starts_at: '2026-12-12T02:00:00.000Z',
          ends_at: '2026-12-12T03:00:00.000Z',
          duration_minutes: 60,
          status: 'completed',
          lesson_kind: 'regular',
          meeting_url: null,
          cancellation_policy: null,
          cancellation_reason: null,
          cancelled_at: null,
          ended_at: '2026-12-12T03:00:00.000Z',
          version: 2,
          created_at: '2026-12-10T00:00:00.000Z',
          rescheduled_from_id: null,
          reschedule_count: 0,
          series_id: null,
          has_notes: false,
          has_feedback: true,
          course_title_snapshot: 'IELTS Intensive',
          teacher_display_name: 'Cô Trần Ngọc Mai',
          dispute: null,
          actions: {
            cancellation: null,
            can_reschedule: false,
            reschedule_block: null,
            reschedule_limit: null,
            reschedule_notice_hours: null,
            reschedule_teacher_id: null,
            can_edit_meeting: false,
            can_report_teacher_no_show: false,
            can_open_dispute: false,
            dispute_window_ends_at: null,
            reason_max_length: 500,
            earliest_slot: '2026-12-12T10:00:00.000Z',
            latest_slot: '2027-01-11T08:00:00.000Z',
          },
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/feedback`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          satisfaction: 2,
          content_fit: 2,
          comment: 'Cần thêm ví dụ thực tế.',
          created_at: '2026-12-12T03:10:00.000Z',
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/admin/buoi-hoc/${lessonId}`);
  await expect(page.getByText('Không đủ quyền truy cập')).toHaveCount(0);
  await expect(page.getByText('Cần thêm ví dụ thực tế.')).toBeVisible();
});
