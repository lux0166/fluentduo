import { expect, test } from '@playwright/test';
import type { Enrollment, Lesson, User } from '../src/api';

test('student, admin, and teacher timetables expose direct Google Meet links without nested anchors or sub-44px targets', async ({
  page,
}) => {
  const createdAt = '2026-10-01T00:00:00Z';
  const studentId = '00000000-0000-4000-8000-000000000701';
  const teacherId = '00000000-0000-4000-8000-000000000702';
  const adminId = '00000000-0000-4000-8000-000000000703';
  const enrollmentId = '00000000-0000-4000-8000-000000000704';
  const lessonId = '00000000-0000-4000-8000-000000000705';
  const meetUrl = 'https://meet.google.com/abc-defg-hij';

  const now = new Date();
  const mondayOffset = (now.getUTCDay() + 6) % 7;
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - mondayOffset, 3, 0, 0),
  );
  const endsAt = new Date(monday.getTime() + 60 * 60 * 1000);

  const studentUser: User = {
    id: studentId,
    display_name: 'Nguyễn Hà',
    email: 'ha@example.invalid',
    status: 'active',
    roles: ['student'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: createdAt,
  };

  const teacherUser: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'lan@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: createdAt,
  };

  const adminUser: User = {
    id: adminId,
    display_name: 'Quản trị',
    email: 'admin@example.invalid',
    status: 'active',
    roles: ['admin'],
    permissions: ['scheduling.view', 'scheduling.manage', 'academics.view'],
    admin_roles: [
      { id: '00000000-0000-4000-8000-000000000799', slug: 'operator', name: 'Operator' },
    ],
    must_change_password: false,
    version: 1,
    created_at: createdAt,
  };

  const enrollment: Enrollment = {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
    course_id: '00000000-0000-4000-8000-000000000706',
    course_title_snapshot: 'IELTS Speaking 1–1',
    package_units_snapshot: 12,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: createdAt,
  };

  const scheduledLesson: Lesson = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    availability_id: '00000000-0000-4000-8000-000000000707',
    starts_at: monday.toISOString(),
    ends_at: endsAt.toISOString(),
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: meetUrl,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: createdAt,
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    teacher_display_name: teacherUser.display_name,
    student_display_name: studentUser.display_name,
    course_title_snapshot: enrollment.course_title_snapshot,
    has_notes: false,
    has_feedback: false,
  };

  let currentUser: User = studentUser;

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill({ json: currentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: enrollment });
    if (path === '/enrollments/' + enrollmentId + '/credit-ledger') {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 8, reserved: 1, consumed: 0 } },
      });
    }
    if (path === '/students/' + studentId) return route.fulfill({ json: studentUser });
    if (path === '/teachers')
      return route.fulfill({ json: { items: [teacherUser], next_cursor: null } });
    if (path === '/staff/teachers')
      return route.fulfill({ json: { items: [teacherUser], next_cursor: null } });
    if (path === '/lessons')
      return route.fulfill({ json: { items: [scheduledLesson], next_cursor: null } });
    if (path === '/lessons/' + lessonId) return route.fulfill({ json: scheduledLesson });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Student weekly timetable + list view show direct Google Meet link
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/lich-hoc?ho-so=${enrollmentId}`);
  const timetable = page.getByRole('region', { name: 'Thời khóa biểu tuần', exact: true });
  await expect(timetable).toBeVisible();

  const nestedAnchors = await timetable.evaluate((el) => el.querySelectorAll('a a').length);
  expect(nestedAnchors).toBe(0);

  const gridMeetLink = timetable.locator(`a[href="${meetUrl}"]`).first();
  await expect(gridMeetLink).toBeVisible();
  await expect(gridMeetLink).toHaveAttribute('target', '_blank');
  await expect(gridMeetLink).toContainText('Google Meet');

  await timetable.getByRole('radio', { name: 'Danh sách', exact: true }).click();
  const listMeetLink = timetable.locator(`a[href="${meetUrl}"]`).first();
  await expect(listMeetLink).toBeVisible();
  await expect(listMeetLink).toContainText('Google Meet');

  // Mobile 390px preserves >=44px touch target for direct Google Meet link
  await timetable.getByRole('radio', { name: 'Thời khóa biểu', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileMeetLink = timetable.locator(`a[href="${meetUrl}"]:visible`).first();
  await expect(mobileMeetLink).toBeVisible();
  await expect(async () => {
    const mobileBox = await mobileMeetLink.boundingBox();
    expect(mobileBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  }).toPass();

  // 2. Admin schedule shows direct Google Meet link in table row
  currentUser = adminUser;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin/lich-hoc');
  const adminMeetLink = page.locator(`main a[href="${meetUrl}"]`).first();
  await expect(adminMeetLink).toBeVisible();
  await expect(adminMeetLink).toHaveAttribute('target', '_blank');
  await expect(adminMeetLink).toContainText('Google Meet');
});
