import { expect, test } from '@playwright/test';
import type { Enrollment, Lesson, User } from '../src/api';
import { dateKey, midnight, shiftDay, weekStart } from '../src/dates';

test('phase 1 teacher ops: default meeting link, bulk apply, recurring & block-day availability, .ics export, Google Calendar, monthly summary, 320px & dark mode', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000310';
  const studentId = '00000000-0000-4000-8000-000000000321';
  const enrollmentId = '00000000-0000-4000-8000-000000000331';
  const lessonMissingId = '00000000-0000-4000-8000-000000000341';
  const lessonReadyId = '00000000-0000-4000-8000-000000000342';

  const today = dateKey();
  const currentWeek = weekStart(today);
  const currentMonth = today.slice(0, 7);
  const futureDay = shiftDay(today, 2);
  const futureStart = new Date(Date.parse(midnight(futureDay)) + 9 * 3_600_000).toISOString();
  const futureEnd = new Date(Date.parse(midnight(futureDay)) + 10 * 3_600_000).toISOString();
  const readyStart = new Date(Date.parse(midnight(futureDay)) + 14 * 3_600_000).toISOString();
  const readyEnd = new Date(Date.parse(midnight(futureDay)) + 15 * 3_600_000).toISOString();

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher-ops@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  let defaultMeetingUrl: string | null = null;
  let profileVersion = 1;
  let lessonMissingMeetingUrl: string | null = null;
  let bulkCalls = 0;
  let batchPreviewCalls = 0;
  let batchApplyCalls = 0;
  let blockDayCalls = 0;
  let icsRequests = 0;

  const currentAvailabilities = [
    {
      id: 'avail-week-1',
      teacher_id: teacherId,
      starts_at: new Date(Date.parse(midnight(currentWeek)) + 9 * 3_600_000).toISOString(),
      ends_at: new Date(Date.parse(midnight(currentWeek)) + 11 * 3_600_000).toISOString(),
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  const makeMissingLesson = (): Lesson => ({
    id: lessonMissingId,
    enrollment_id: enrollmentId,
    teacher_id: teacherId,
    student_id: studentId,
    availability_id: 'avail-week-1',
    starts_at: futureStart,
    ends_at: futureEnd,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: lessonMissingMeetingUrl,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    has_notes: false,
    course_title_snapshot: 'IELTS Speaking',
    version: lessonMissingMeetingUrl ? 2 : 1,
    created_at: '2026-01-01T00:00:00Z',
  });

  const readyLesson: Lesson = {
    id: lessonReadyId,
    enrollment_id: enrollmentId,
    teacher_id: teacherId,
    student_id: studentId,
    availability_id: 'avail-week-1',
    starts_at: readyStart,
    ends_at: readyEnd,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: 'https://zoom.us/j/99887766',
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    has_notes: false,
    course_title_snapshot: 'IELTS Speaking',
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const enrollments: Enrollment[] = [
    {
      id: enrollmentId,
      student_id: studentId,
      mentor_id: teacherId,
      course_id: '00000000-0000-4000-8000-000000000351',
      course_title_snapshot: 'IELTS Speaking',
      student_display_name: 'Nguyễn Minh Hà',
      package_units_snapshot: 12,
      onboarding_policy_snapshot: 'flexible',
      onboarding_status: 'not_applicable',
      status: 'active',
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacher });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-ops' } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: '2026-11-26T09:00:00Z',
          counts: {
            total: 1,
            active: 1,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            due_reassessments: 0,
            awaiting_onboarding: 0,
            closed: 0,
          },
          items: enrollments.map((item) => ({
            enrollment_id: item.id,
            student_id: item.student_id,
            student_name: item.student_display_name ?? 'Nguyễn Minh Hà',
            mentor_id: item.mentor_id,
            course_id: item.course_id,
            course_title: item.course_title_snapshot,
            package_units: item.package_units_snapshot,
            onboarding_policy: item.onboarding_policy_snapshot,
            onboarding_status: item.onboarding_status,
            status: item.status,
            version: item.version,
            available_lesson_units: 10,
            booked_lesson_units: 2,
            completed_lessons_count: 0,
            last_completed_lesson_at: null,
            next_scheduled_lesson_at: futureStart,
            days_since_last_lesson: null,
            overdue_assignments_count: 0,
            pending_grading_count: 0,
            reassessment_due: false,
            risk_flags: [],
            created_at: item.created_at,
          })),
        },
      });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: enrollments, next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: enrollments[0] });
    }
    if (path === `/api/v1/students/${studentId}`) {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: 'Nguyễn Minh Hà',
          email: 'ha@example.invalid',
          phone: null,
          goal: 'IELTS 7.0',
          current_level: 'B1',
          notes: null,
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
    }
    if (path === '/api/v1/teachers/me/profile' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          user_id: teacherId,
          display_name: teacher.display_name,
          bio: 'IELTS Mentor',
          timezone: 'Asia/Ho_Chi_Minh',
          default_meeting_url: defaultMeetingUrl,
          version: profileVersion,
        },
      });
    }
    if (path === '/api/v1/teachers/me/profile' && req.method() === 'PATCH') {
      const body = req.postDataJSON() as { default_meeting_url: string | null; version: number };
      defaultMeetingUrl = body.default_meeting_url || null;
      profileVersion += 1;
      return route.fulfill({
        json: {
          user_id: teacherId,
          display_name: teacher.display_name,
          bio: 'IELTS Mentor',
          timezone: 'Asia/Ho_Chi_Minh',
          default_meeting_url: defaultMeetingUrl,
          version: profileVersion,
        },
      });
    }
    if (path === '/api/v1/lessons/bulk-meeting-link' && req.method() === 'POST') {
      bulkCalls += 1;
      if (!defaultMeetingUrl) {
        return route.fulfill({
          status: 422,
          json: { code: 'DEFAULT_MEETING_URL_NOT_SET' },
        });
      }
      const updated = lessonMissingMeetingUrl ? 0 : 1;
      lessonMissingMeetingUrl = defaultMeetingUrl;
      return route.fulfill({
        json: {
          updated_count: updated,
          skipped_count: 1,
          lesson_ids: updated ? [lessonMissingId] : [],
        },
      });
    }
    if (path === '/api/v1/lessons') {
      return route.fulfill({
        json: { items: [makeMissingLesson(), readyLesson], next_cursor: null },
      });
    }
    if (path === `/api/v1/lessons/${lessonMissingId}`) {
      return route.fulfill({
        json: {
          ...makeMissingLesson(),
          actions: {
            can_reschedule: true,
            can_edit_meeting: true,
            cancellation: 'release',
            reason_max_length: 500,
          },
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonMissingId}/agenda`) {
      return route.fulfill({
        json: {
          lesson_id: lessonMissingId,
          focus_prompt: '',
          warmup_tasks: '',
          student_questions: '',
          version: 0,
          can_edit: true,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonMissingId}/learning-goals`) {
      return route.fulfill({
        json: { items: [], available_items: [], can_edit: false, version: 1 },
      });
    }
    if (path === `/api/v1/lessons/${lessonMissingId}/notes`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/teaching-context`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          target_description: 'IELTS 7.0',
          mentor_name: 'Trần Lan',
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
    if (path === '/api/v1/teacher/dashboard') {
      const missingItems = lessonMissingMeetingUrl
        ? []
        : [
            {
              id: lessonMissingId,
              enrollment_id: enrollmentId,
              student_id: studentId,
              student_name: 'Nguyễn Minh Hà',
              course_title: 'IELTS Speaking',
              starts_at: futureStart,
              ends_at: futureEnd,
              status: 'scheduled',
              lesson_kind: 'regular',
              meeting_url: null,
              has_notes: false,
            },
          ];
      return route.fulfill({
        json: {
          today,
          as_of: new Date().toISOString(),
          counts: {
            active_students: 1,
            active_enrollments: 1,
            lessons_today: 0,
            overdue_lessons: 0,
            missing_meeting_links: missingItems.length,
            pending_grading: 0,
            awaiting_onboarding: 0,
            due_reassessments: 0,
            pending_ai_jobs: 0,
          },
          lessons_today: { count: 0, items: [] },
          overdue_lessons: { count: 0, items: [] },
          missing_meeting_link_lessons: { count: missingItems.length, items: missingItems },
          pending_grading_assignments: { count: 0, items: [] },
          awaiting_onboarding_enrollments: { count: 0, items: [] },
          due_reassessments: { count: 0, items: [] },
          pending_ai_jobs: { count: 0, items: [] },
        },
      });
    }
    if (path === '/api/v1/teacher-availabilities' && req.method() === 'GET') {
      return route.fulfill({ json: { items: currentAvailabilities, next_cursor: null } });
    }
    if (path === '/api/v1/teacher-availabilities/batch/preview' && req.method() === 'POST') {
      batchPreviewCalls += 1;
      const body = req.postDataJSON() as { slots: Array<{ starts_at: string; ends_at: string }> };
      return route.fulfill({
        json: {
          created_count: body.slots.length,
          skipped_overlap_count: 1,
          skipped_past_count: 0,
          created: body.slots.map((slot, idx) => ({
            id: `preview-${idx}`,
            teacher_id: teacherId,
            starts_at: slot.starts_at,
            ends_at: slot.ends_at,
            version: 1,
          })),
          skipped_overlap: [],
          skipped_past: [],
        },
      });
    }
    if (path === '/api/v1/teacher-availabilities/batch' && req.method() === 'POST') {
      batchApplyCalls += 1;
      const body = req.postDataJSON() as { slots: Array<{ starts_at: string; ends_at: string }> };
      return route.fulfill({
        status: 201,
        json: {
          created_count: body.slots.length,
          skipped_overlap_count: 1,
          skipped_past_count: 0,
          created: body.slots.map((slot, idx) => ({
            id: `created-${batchApplyCalls}-${idx}`,
            teacher_id: teacherId,
            starts_at: slot.starts_at,
            ends_at: slot.ends_at,
            version: 1,
          })),
          skipped_overlap: [],
          skipped_past: [],
        },
      });
    }
    if (path === '/api/v1/teacher-availabilities/block-day' && req.method() === 'POST') {
      blockDayCalls += 1;
      const body = req.postDataJSON() as { date: string };
      return route.fulfill({
        json: {
          date: body.date,
          deleted_ids: ['avail-free-1'],
          skipped_with_lessons: [
            {
              id: 'avail-kept-1',
              teacher_id: teacherId,
              starts_at: futureStart,
              ends_at: futureEnd,
              version: 1,
            },
          ],
          skipped_spanning_midnight: [],
          booked_lessons: [
            {
              id: lessonMissingId,
              student_name: 'Nguyễn Minh Hà',
              starts_at: futureStart,
              ends_at: futureEnd,
              status: 'scheduled',
            },
          ],
        },
      });
    }
    if (path === '/api/v1/teacher/schedule.ics') {
      icsRequests += 1;
      return route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'attachment; filename="fluentduo-schedule.ics"',
        },
        body: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//FluentDuo//Schedule//EN\r\nEND:VCALENDAR\r\n',
      });
    }
    if (path === '/api/v1/teacher/teaching-summary') {
      const requestedMonth = url.searchParams.get('month') ?? currentMonth;
      return route.fulfill({
        json: {
          month: requestedMonth,
          timezone: 'Asia/Ho_Chi_Minh',
          completed_lessons: 6,
          taught_hours: 7.5,
          upcoming_scheduled_lessons: 3,
          upcoming_booked_hours: 3,
          overdue_unconfirmed_lessons: 1,
          no_show_lessons: 0,
          cancelled_lessons: 1,
          completed_missing_notes: 2,
        },
      });
    }
    if (path === '/api/v1/reports/teaching-quality') {
      return route.fulfill({
        status: 422,
        json: { code: 'REPORT_NOT_FINAL' },
      });
    }
    if (path === '/api/v1/scheduling/limits') {
      return route.fulfill({
        json: { min_availability_ms: 3_600_000, max_range_ms: 2_592_000_000 },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Bulk apply without default URL -> helpful DEFAULT_MEETING_URL_NOT_SET error linking to /teacher/thong-tin
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/teacher');
  await expect(page.getByRole('link', { name: /Tháng này: 6 buổi · 7,5g đã dạy/ })).toBeVisible();
  await page.getByRole('button', { name: 'Gán link mặc định (1)', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Cài link mặc định ngay', exact: true }),
  ).toBeVisible();
  expect(bulkCalls).toBe(1);

  // 2. Save default meeting link in /teacher/thong-tin (and verify clear + re-save)
  await page.getByRole('link', { name: 'Cài link mặc định ngay', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/thong-tin$/);
  await page.locator('#default-meeting-url').fill('https://meet.google.com/abc-defg-hij');
  await page.getByRole('button', { name: 'Lưu link mặc định', exact: true }).click();
  await expect(page.getByText('Đã lưu link phòng học mặc định.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Xóa link mặc định', exact: true }).click();
  await expect(page.getByText('Đã xóa link phòng học mặc định.', { exact: true })).toBeVisible();
  await page.locator('#default-meeting-url').fill('https://meet.google.com/abc-defg-hij');
  await page.getByRole('button', { name: 'Lưu link mặc định', exact: true }).click();
  await expect(page.getByText('Đã lưu link phòng học mặc định.', { exact: true })).toBeVisible();

  // 3. /teacher/hom-nay uses balanced 6-card KPI grid without obsolete external link warning or "timeline" leak
  await page.goto('/teacher/hom-nay');
  await expect(page.locator('.teacher-today-kpis .teacher-kpi-card')).toHaveCount(6);
  await expect(page.getByText('Thiếu link phòng học')).toHaveCount(0);
  await expect(page.getByText('Chưa có link phòng học')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Xem lịch dạy/ })).toBeVisible();
  await expect(page.getByText(/timeline/i)).toHaveCount(0);

  // Also test 1-click bulk apply from /teacher schedule
  lessonMissingMeetingUrl = null;
  await page.goto('/teacher');
  await page.getByRole('button', { name: 'Gán link mặc định (1)', exact: true }).click();
  await expect(page.getByText('Đã gán link phòng học cho 1 buổi.', { exact: true })).toBeVisible();
  expect(bulkCalls).toBe(2);

  // 4. .ics export download from /teacher
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất .ics', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('fluentduo-schedule.ics');
  expect(icsRequests).toBe(1);

  // 5. Google Calendar link on /teacher/buoi-hoc/:id with rel="noopener noreferrer"
  await page.goto(`/teacher/buoi-hoc/${lessonMissingId}`);
  const gcalLink = page.getByRole('link', { name: 'Thêm vào Google Calendar', exact: true });
  await expect(gcalLink).toBeVisible();
  await expect(gcalLink).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(gcalLink).toHaveAttribute(
    'href',
    /^https:\/\/calendar\.google\.com\/calendar\/render\?/,
  );

  // 6. Recurring availability, Copy Week & Block Day Off modal on /teacher/gio-ranh
  await page.goto('/teacher/gio-ranh');
  await page.getByRole('button', { name: 'Lặp lại / Sao chép', exact: true }).click();
  const batchDialog = page.getByRole('dialog', { name: 'Mở lịch rảnh hàng loạt', exact: true });
  await expect(batchDialog).toBeVisible();

  // Tab 1: Copy Week preview + apply
  await batchDialog.getByRole('button', { name: 'Xem trước sao chép', exact: true }).click();
  await expect(batchDialog.getByText('1 khung sẽ tạo', { exact: true })).toBeVisible();
  await expect(batchDialog.getByText('1 bỏ qua do trùng', { exact: true })).toBeVisible();
  await batchDialog.getByRole('button', { name: 'Áp dụng sao chép', exact: true }).click();
  expect(batchPreviewCalls).toBe(1);
  expect(batchApplyCalls).toBe(1);

  // Reopen -> Tab 2: Recurring 2-week preview + apply (and verify >=44px touch targets)
  await page.getByRole('button', { name: 'Lặp lại / Sao chép', exact: true }).click();
  await batchDialog.getByRole('tab', { name: 'Lặp lại theo tuần', exact: true }).click();
  for (const sel of ['.batch-modal-tabs .teacher-tab-btn', '.batch-weekday-btn']) {
    for (const loc of await batchDialog.locator(sel).all()) {
      const box = await loc.boundingBox();
      expect(box && box.height >= 44 && box.width >= 44, `Target >= 44px for ${sel}`).toBe(true);
    }
  }
  await batchDialog.getByRole('button', { name: 'Xem trước lịch lặp', exact: true }).click();
  await expect(batchDialog.getByText(/khung sẽ tạo/)).toBeVisible();
  await batchDialog.getByRole('button', { name: 'Áp dụng lịch lặp', exact: true }).click();
  expect(batchPreviewCalls).toBe(2);
  expect(batchApplyCalls).toBe(2);

  // Reopen -> Tab 3: Block Day Off warning, then change date and close (preserves reload + focus)
  await page.getByRole('button', { name: 'Lặp lại / Sao chép', exact: true }).click();
  await batchDialog.getByRole('tab', { name: 'Chặn ngày nghỉ', exact: true }).click();
  await batchDialog.getByRole('button', { name: 'Chặn ngày nghỉ', exact: true }).click();
  expect(blockDayCalls).toBe(1);
  await expect(batchDialog.getByText(/Nguyễn Minh Hà/)).toBeVisible();
  await expect(batchDialog.locator(`a[href="/teacher/buoi-hoc/${lessonMissingId}"]`)).toBeVisible();
  await batchDialog.getByRole('button', { name: 'Hoàn tất', exact: true }).click();
  await expect(batchDialog).toHaveCount(0);
  await expect(page.getByText(/Đã chặn ngày nghỉ/)).toBeVisible();
  await expect(page.locator('#availability-batch')).toBeFocused();

  await page.getByRole('button', { name: 'Lặp lại / Sao chép', exact: true }).click();
  await batchDialog.getByRole('tab', { name: 'Chặn ngày nghỉ', exact: true }).click();
  await batchDialog.getByRole('button', { name: 'Chặn ngày nghỉ', exact: true }).click();
  await batchDialog.locator('#block-day-date').fill(shiftDay(today, 3));
  await batchDialog
    .locator('.form-actions')
    .getByRole('button', { name: 'Đóng', exact: true })
    .click();
  await expect(batchDialog).toHaveCount(0);
  await expect(page.getByText(/Đã chặn ngày nghỉ/)).toBeVisible();
  await expect(page.locator('#availability-batch')).toBeFocused();

  // 7. Monthly operational summary on /teacher/chat-luong
  await page.goto('/teacher/chat-luong');
  await expect(
    page.getByText('Giờ Việt Nam · Số liệu vận hành (không bao gồm đánh giá học viên)', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText('Buổi đã dạy', { exact: true })).toBeVisible();
  await expect(page.getByText('Giờ đã dạy', { exact: true })).toBeVisible();
  await expect(page.getByText('Buổi sắp tới (3g)', { exact: true })).toBeVisible();
  await expect(page.getByText('Thiếu tổng kết', { exact: true })).toBeVisible();
  await expect(page.locator('#quality-month')).toHaveJSProperty('tagName', 'SELECT');

  // 8. Verify 320px zero horizontal overflow, dark mode, and no 700 font weight in .teacher-workspace
  await page.setViewportSize({ width: 320, height: 844 });
  for (const route of [
    '/teacher',
    '/teacher/hom-nay',
    '/teacher/gio-ranh',
    '/teacher/thong-tin',
    '/teacher/chat-luong',
  ]) {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(noOverflow, `No horizontal overflow on ${route} at 320px`).toBe(true);
    const has700Weight = await page.evaluate(() => {
      const root = document.querySelector('.teacher-workspace');
      if (!root) return false;
      for (const el of root.querySelectorAll('*')) {
        const w = Number(getComputedStyle(el).fontWeight);
        if (w >= 700) return true;
      }
      return false;
    });
    expect(has700Weight, `No >=700 font-weight on ${route}`).toBe(false);
  }

  await page.locator('.teacher-theme-toggle').click();
  await expect(page.locator('.teacher-workspace')).toHaveAttribute('data-theme', 'dark');
  const darkNoOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(darkNoOverflow).toBe(true);
});
