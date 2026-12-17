import { expect, test } from '@playwright/test';
import type { Enrollment, Lesson, User } from '../src/api';
import { dateKey, midnight, shiftDay } from '../src/dates';

test('teacher workspace fixes timeline, sidebar a11y, popover, touch targets, CSS cascade, URL filters, inline meeting link, and slot prefill', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000010';
  const studentAId = '00000000-0000-4000-8000-000000000021';
  const studentBId = '00000000-0000-4000-8000-000000000022';
  const enrollmentAId = '00000000-0000-4000-8000-000000000031';
  const enrollmentBId = '00000000-0000-4000-8000-000000000032';
  const lessonId = '00000000-0000-4000-8000-000000000041';

  const today = dateKey();
  const todayMidnightMs = Date.parse(midnight(today));
  const lessonStart = new Date(todayMidnightMs + 10 * 3_600_000).toISOString(); // 10:00 VN
  const lessonEnd = new Date(todayMidnightMs + 11 * 3_600_000).toISOString(); // 11:00 VN
  const overnightStart = new Date(todayMidnightMs + 22 * 3_600_000).toISOString(); // 22:00 VN
  const overnightEnd = new Date(
    Date.parse(midnight(shiftDay(today, 1))) + 8 * 3_600_000,
  ).toISOString(); // next day 08:00 VN

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  // Omit student_display_name intentionally to verify TeacherShell resolves via readStudentProfile
  const enrollments: Enrollment[] = [
    {
      id: enrollmentAId,
      student_id: studentAId,
      mentor_id: teacherId,
      course_id: '00000000-0000-4000-8000-000000000051',
      course_title_snapshot: 'IELTS Speaking',
      package_units_snapshot: 12,
      onboarding_policy_snapshot: 'flexible',
      onboarding_status: 'not_applicable',
      status: 'active',
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: enrollmentBId,
      student_id: studentBId,
      mentor_id: teacherId,
      course_id: '00000000-0000-4000-8000-000000000052',
      course_title_snapshot: 'Giao tiếp công sở',
      package_units_snapshot: 12,
      onboarding_policy_snapshot: 'flexible',
      onboarding_status: 'not_applicable',
      status: 'active',
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  let currentMeetingUrl: string | null = null;
  let currentLessonVersion = 1;
  let rosterRequests = 0;
  let studentProfileRequests = 0;
  let lessonsRequests = 0;
  let checkpointRoleParam: string | null = null;
  const patchedMeetingUrls: string[] = [];
  const createdAvailabilities: Array<{ starts_at: string; ends_at: string }> = [];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') {
      await route.fulfill({ json: teacher });
      return;
    }
    if (path === '/api/v1/auth/csrf') {
      await route.fulfill({ json: { csrf_token: 'test-csrf-token' } });
      return;
    }
    if (path === '/api/v1/notifications') {
      await route.fulfill({ json: { items: [], next_cursor: null, unread_count: 3 } });
      return;
    }
    if (path === '/api/v1/teacher/roster') {
      rosterRequests += 1;
      await route.fulfill({
        json: {
          as_of: '2026-11-26T09:00:00Z',
          counts: {
            total: 2,
            active: 2,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            due_reassessments: 0,
            awaiting_onboarding: 0,
            closed: 0,
          },
          items: [
            {
              enrollment_id: enrollmentAId,
              student_id: studentAId,
              student_name: 'Nguyễn Minh Hà',
              mentor_id: teacherId,
              course_id: '00000000-0000-4000-8000-000000000051',
              course_title: 'IELTS Speaking',
              package_units: 12,
              onboarding_policy: 'flexible',
              onboarding_status: 'not_applicable',
              status: 'active',
              version: 1,
              available_lesson_units: 10,
              booked_lesson_units: 1,
              completed_lessons_count: 1,
              last_completed_lesson_at: null,
              next_scheduled_lesson_at: lessonStart,
              days_since_last_lesson: null,
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              risk_flags: [],
              created_at: '2026-01-01T00:00:00Z',
            },
            {
              enrollment_id: enrollmentBId,
              student_id: studentBId,
              student_name: 'Phạm Quốc Bảo',
              mentor_id: teacherId,
              course_id: '00000000-0000-4000-8000-000000000052',
              course_title: 'Giao tiếp công sở',
              package_units: 12,
              onboarding_policy: 'flexible',
              onboarding_status: 'not_applicable',
              status: 'active',
              version: 1,
              available_lesson_units: 10,
              booked_lesson_units: 0,
              completed_lessons_count: 2,
              last_completed_lesson_at: null,
              next_scheduled_lesson_at: null,
              days_since_last_lesson: null,
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              risk_flags: [],
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
        },
      });
      return;
    }
    if (path === '/api/v1/enrollments') {
      await route.fulfill({ json: { items: enrollments, next_cursor: null } });
      return;
    }
    if (path === `/api/v1/students/${studentAId}`) {
      studentProfileRequests += 1;
      await route.fulfill({
        json: {
          user_id: studentAId,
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
      return;
    }
    if (path === `/api/v1/students/${studentBId}`) {
      studentProfileRequests += 1;
      await route.fulfill({
        json: {
          user_id: studentBId,
          display_name: 'Phạm Quốc Bảo',
          email: 'bao@example.invalid',
          phone: null,
          goal: 'Giao tiếp',
          current_level: 'A2',
          notes: null,
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
      return;
    }
    const makeLesson = (): Lesson => ({
      id: lessonId,
      enrollment_id: enrollmentAId,
      teacher_id: teacherId,
      student_id: studentAId,
      availability_id: '00000000-0000-4000-8000-000000000061',
      starts_at: lessonStart,
      ends_at: lessonEnd,
      duration_minutes: 60,
      status: 'scheduled',
      lesson_kind: 'regular',
      meeting_url: currentMeetingUrl,
      cancellation_policy: null,
      cancellation_reason: null,
      cancelled_at: null,
      ended_at: null,
      rescheduled_from_id: null,
      reschedule_count: 0,
      series_id: null,
      has_notes: false,
      version: currentLessonVersion,
      created_at: '2026-01-01T00:00:00Z',
    });

    if (path === '/api/v1/lessons') {
      lessonsRequests += 1;
      await route.fulfill({ json: { items: [makeLesson()], next_cursor: null } });
      return;
    }
    if (path === `/api/v1/lessons/${lessonId}`) {
      await route.fulfill({
        json: {
          ...makeLesson(),
          actions: {
            can_reschedule: true,
            cancellation: 'release',
            reason_max_length: 500,
          },
        },
      });
      return;
    }
    if (path === `/api/v1/lessons/${lessonId}/meeting-link` && req.method() === 'PATCH') {
      const body = req.postDataJSON() as { meeting_url: string };
      currentMeetingUrl = body.meeting_url;
      currentLessonVersion += 1;
      patchedMeetingUrls.push(body.meeting_url);
      await route.fulfill({ json: makeLesson() });
      return;
    }
    if (path === '/api/v1/teacher-availabilities' && req.method() === 'POST') {
      const body = req.postDataJSON() as { starts_at: string; ends_at: string };
      createdAvailabilities.push({ starts_at: body.starts_at, ends_at: body.ends_at });
      await route.fulfill({
        status: 201,
        json: {
          id: 'avail-created',
          teacher_id: teacherId,
          starts_at: body.starts_at,
          ends_at: body.ends_at,
          version: 1,
          created_at: '2026-01-01T00:00:00Z',
        },
      });
      return;
    }
    if (path === '/api/v1/teacher-availabilities') {
      await route.fulfill({
        json: {
          items: [
            {
              id: 'avail-day',
              teacher_id: teacherId,
              starts_at: new Date(todayMidnightMs + 9 * 3_600_000).toISOString(),
              ends_at: new Date(todayMidnightMs + 12 * 3_600_000).toISOString(),
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
            },
            {
              id: 'avail-overnight',
              teacher_id: teacherId,
              starts_at: overnightStart,
              ends_at: overnightEnd,
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
      return;
    }
    if (path === '/api/v1/scheduling/limits') {
      await route.fulfill({
        json: { min_availability_ms: 3_600_000, max_range_ms: 2_592_000_000 },
      });
      return;
    }
    if (path === '/api/v1/reassessment-checkpoints') {
      checkpointRoleParam = url.searchParams.get('role');
      await route.fulfill({ json: { items: [], next_cursor: null } });
      return;
    }
    await route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/teacher');
  await expect(page.getByRole('heading', { name: 'Lịch dạy', exact: true })).toBeVisible();

  const auroraStage = page.locator('.teacher-viewport .teacher-aurora-stage');
  await expect(auroraStage).toHaveAttribute('aria-hidden', 'true');
  await expect(auroraStage).toHaveCSS('pointer-events', 'none');
  await expect(auroraStage.locator('canvas.aurora-canvas')).toBeAttached();

  // Finding 9: unique topbar Thông báo link + exact agenda links + strict-mode unique student name (availability.spec.ts:513)
  await expect(page.getByRole('link', { name: 'Thông báo', exact: true })).toHaveCount(1);
  await expect(page.getByText('Nguyễn Minh Hà', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Xem buổi học', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Xem hồ sơ', exact: true })).toBeVisible();

  // Finding 7: redundant Chất lượng giảng dạy button removed from Schedule <main> heading
  await expect(
    page.locator('main').getByRole('link', { name: 'Chất lượng giảng dạy', exact: true }),
  ).toHaveCount(0);

  // Finding 5: CSS cascade keeps scoped teacher cool-neutral azure accent #0b74de on .text-link and clean --fd-shadow-dialog
  const textLinkColor = await page
    .getByRole('link', { name: 'Xem buổi học', exact: true })
    .evaluate((el) => getComputedStyle(el).color);
  expect(textLinkColor).toBe('rgb(11, 116, 222)');
  const dialogShadow = await page
    .locator('.teacher-workspace')
    .evaluate((el) => getComputedStyle(el).getPropertyValue('--fd-shadow-dialog'));
  expect(dialogShadow).not.toContain('13 28 77');
  expect(dialogShadow).not.toContain('13, 28, 77');

  // Finding 1: coverage bar below ruler, 1-hour block wide enough, now-line only on today's row,
  // overnight availability doesn't stretch to 24:00 or paint a phantom band on today's row
  const rulerBox = await page.locator('.schedule-ruler-row').boundingBox();
  const coverageBox = await page.locator('.schedule-coverage-bar').boundingBox();
  expect(rulerBox && coverageBox).toBeTruthy();
  if (rulerBox && coverageBox) {
    expect(coverageBox.y).toBeGreaterThanOrEqual(rulerBox.y + rulerBox.height - 2);
  }
  const nowPill = page.locator('.schedule-now-pill');
  if ((await nowPill.count()) > 0) {
    const pillBox = await nowPill.boundingBox();
    expect(pillBox).toBeTruthy();
    if (pillBox) {
      for (const tick of await page.locator('.schedule-hour-cell span').all()) {
        const tickBox = await tick.boundingBox();
        if (tickBox) {
          const overlaps =
            pillBox.x < tickBox.x + tickBox.width &&
            pillBox.x + pillBox.width > tickBox.x &&
            pillBox.y < tickBox.y + tickBox.height &&
            pillBox.y + pillBox.height > tickBox.y;
          expect(overlaps, 'now-pill must not overlap hour labels').toBe(false);
        }
      }
    }
  }
  const blockBox = await page.locator('.schedule-block').first().boundingBox();
  expect(blockBox && blockBox.width >= 90).toBe(true);
  await expect(page.locator('.schedule-track-row:not(.is-today) .schedule-now-line')).toHaveCount(
    0,
  );
  await expect(page.locator('.schedule-hour-cell', { hasText: '23:00' })).toHaveCount(0);
  await expect(
    page.locator('.schedule-track-row.is-today .schedule-availability-band'),
  ).toHaveCount(1);

  // Finding 4: all toolbar & sidebar interactive controls >= 44px
  for (const selector of [
    '.teacher-sidebar-toggle',
    '.teacher-sidebar-search',
    '.teacher-course-item',
    '.schedule-step-btn',
    '.schedule-today-btn',
    '.schedule-segmented button',
    '.schedule-course-select',
    '.schedule-add-btn',
  ]) {
    for (const loc of await page.locator(selector).all()) {
      const box = await loc.boundingBox();
      expect(box && box.height >= 44 && box.width >= 44, `Target >= 44px for ${selector}`).toBe(
        true,
      );
    }
  }

  // Finding 3 + D1: open floating popover, check keyboard focus, 44px controls, viewport clamping, and inline meeting link edit
  await page.locator('.schedule-block').first().click();
  const popover = page.getByRole('dialog', { name: 'Chi tiết nhanh buổi học', exact: true });
  await expect(popover).toBeVisible();
  const closeBtn = popover.getByRole('button', { name: 'Đóng chi tiết nhanh', exact: true });
  await expect(closeBtn).toBeFocused();
  const popBox = await popover.boundingBox();
  expect(popBox && popBox.y >= 0 && popBox.y + popBox.height <= 900).toBe(true);
  for (const sel of [
    '.lesson-popover-close',
    '.lesson-popover-primary',
    '.lesson-popover-secondary',
    '.lesson-popover-inline-btn',
  ]) {
    const b = await popover.locator(sel).boundingBox();
    expect(b && b.height >= 44, `Popover control >= 44px for ${sel}`).toBe(true);
  }

  // Finding 3: Tab / Shift+Tab focus wraparound stays inside popover
  await page.keyboard.press('Shift+Tab');
  await expect(popover.getByRole('link', { name: 'Hồ sơ học viên', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(closeBtn).toBeFocused();

  // Clicking empty track space with realistic mouse-hold delay while popover is open ONLY dismisses popover
  const outsideTrackPoint = await page.evaluate(() => {
    const pop = document.querySelector('.lesson-popover')?.getBoundingClientRect();
    const scroll = document.querySelector('.schedule-grid-scroll')?.getBoundingClientRect();
    const track = document
      .querySelector('.schedule-track-row.is-today .schedule-track-canvas')
      ?.getBoundingClientRect();
    if (!pop || !scroll || !track) return { x: 760, y: 30 };
    const candidateX = Math.max(pop.right + 28, track.left + 760);
    const clampedClientX = Math.min(candidateX, scroll.right - 24);
    const localX = Math.max(24, Math.round(clampedClientX - track.left));
    return { x: localX, y: 30 };
  });
  await page.locator('.schedule-track-row.is-today .schedule-track-canvas').click({
    position: outsideTrackPoint,
    delay: 120,
  });
  await expect(popover).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Thêm giờ rảnh', exact: true })).toHaveCount(0);

  // Pressing Ctrl+K while popover is open dismisses popover and keeps Tab navigation working inside Quick Search
  await page.locator('.schedule-block').first().click();
  await expect(popover).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(popover).toHaveCount(0);
  const quickSearchFromPopover = page.getByRole('dialog', { name: 'Tìm nhanh', exact: true });
  await expect(quickSearchFromPopover).toBeVisible();
  const quickInput = quickSearchFromPopover.getByLabel('Tìm học viên, khóa học hoặc trang', {
    exact: true,
  });
  await expect(quickInput).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(quickInput).not.toBeFocused();
  const focusMovedInsideSearch = await quickSearchFromPopover.evaluate((el) =>
    el.contains(document.activeElement),
  );
  expect(focusMovedInsideSearch).toBe(true);
  await page.keyboard.press('Escape');
  await expect(quickSearchFromPopover).toHaveCount(0);

  // Reopen popover, scroll horizontally: repositions while visible, dismisses once hidden behind sticky column
  await page.locator('.schedule-block').first().click();
  await expect(popover).toBeVisible();
  const beforeScrollX = (await popover.boundingBox())?.x ?? 0;
  await page.locator('.schedule-grid-scroll').evaluate((el) => {
    el.scrollLeft = 80;
  });
  await expect
    .poll(async () => (await popover.boundingBox())?.x ?? beforeScrollX)
    .not.toBe(beforeScrollX);
  await page.locator('.schedule-grid-scroll').evaluate((el) => {
    el.scrollLeft = 600;
  });
  await expect(popover).toHaveCount(0);
  await page.locator('.schedule-grid-scroll').evaluate((el) => {
    el.scrollLeft = 0;
  });

  // Reopen popover, cancel MeetingForm -> restores focus to lesson block without reloading /lessons
  await page.locator('.schedule-block').first().click();
  await expect(popover).toBeVisible();
  const lessonsBeforeCancel = lessonsRequests;
  await popover.getByRole('button', { name: 'Thêm link', exact: true }).click();
  const meetingDialog = page.getByRole('dialog', { name: 'Thêm liên kết học', exact: true });
  await expect(meetingDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(meetingDialog).toHaveCount(0);
  await expect(page.locator('.schedule-block').first()).toBeFocused();
  expect(lessonsRequests).toBe(lessonsBeforeCancel);

  // Save inline meeting link via popover
  await page.locator('.schedule-block').first().click();
  await popover.getByRole('button', { name: 'Thêm link', exact: true }).click();
  await expect(meetingDialog).toBeVisible();
  await meetingDialog
    .getByLabel('Liên kết phòng học', { exact: true })
    .fill('https://meet.google.com/abc-defg-hij');
  await meetingDialog.getByRole('button', { name: 'Lưu liên kết', exact: true }).click();
  await expect(page.getByText('Đã lưu liên kết học.', { exact: true })).toBeVisible();
  expect(patchedMeetingUrls).toEqual(['https://meet.google.com/abc-defg-hij']);

  // Finding 1: Day + Student view renders availability bands
  await page.getByRole('button', { name: 'Ngày', exact: true }).click();
  await expect(page).toHaveURL(/xem=day/);
  await expect(page.locator('.schedule-availability-band').first()).toBeVisible();

  // D3: clicking empty track canvas opens AvailabilityForm prefilled and submits POST /teacher-availabilities
  const track = page.locator('.schedule-track-canvas').first();
  await track.click({ position: { x: 640, y: 30 } });
  const availDialog = page.getByRole('dialog', { name: 'Thêm giờ rảnh', exact: true });
  await expect(availDialog).toBeVisible();
  const prefilledStart = await availDialog.getByLabel('Bắt đầu', { exact: true }).inputValue();
  const prefilledEnd = await availDialog.getByLabel('Kết thúc', { exact: true }).inputValue();
  expect(prefilledStart).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  expect(prefilledEnd).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  await availDialog.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(page.getByText('Đã thêm giờ rảnh.', { exact: true })).toBeVisible();
  expect(createdAvailabilities.length).toBe(1);
  expect(checkpointRoleParam).toBe('teacher');

  // Phase 1: clicking exposed portion of existing availability band opens AvailabilityForm for edit/delete
  await page
    .locator('.schedule-availability-band.is-interactive')
    .first()
    .click({ position: { x: 24, y: 20 } });
  const editAvailDialog = page.getByRole('dialog', { name: 'Sửa giờ rảnh', exact: true });
  await expect(editAvailDialog).toBeVisible();
  await editAvailDialog.getByRole('button', { name: 'Hủy', exact: true }).click();
  await expect(editAvailDialog).toHaveCount(0);

  // D2 + Finding 6: clicking a sidebar course filters the schedule and shows clear-filter action when empty
  await page.getByRole('button', { name: 'Tuần', exact: true }).click();
  await page.locator('.teacher-course-item', { hasText: 'Giao tiếp công sở' }).click();
  await expect(page).toHaveURL(/khoa=Giao/);
  await expect(
    page.getByRole('button', { name: 'Xóa bộ lọc khóa học', exact: true }).first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Xóa bộ lọc khóa học', exact: true }).first().click();
  await expect(page).toHaveURL(/\/teacher$/);

  // Finding 6: Ctrl+K resolves student names via readStudentProfile (not 'Học viên')
  await page.keyboard.press('Control+k');
  const searchDialog = page.getByRole('dialog', { name: 'Tìm nhanh', exact: true });
  await expect(searchDialog).toBeVisible();
  await expect(searchDialog.getByText('Nguyễn Minh Hà', { exact: true })).toBeVisible();
  await expect(searchDialog.getByText('Phạm Quốc Bảo', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // Finding 6: navigating weeks does NOT re-paginate /teacher/roster or call /students/*
  await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
  await page.getByRole('button', { name: 'Hôm nay', exact: true }).click();
  expect(rosterRequests).toBe(1);
  expect(studentProfileRequests).toBe(0);

  // Finding 5: at 1024px (inside 801-1180px), .account-meta stays visible
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(page.locator('.shell-header.teacher-topbar .account-meta')).toBeVisible();

  // Finding 2: collapsed desktop sidebar preserves accessible names, tooltips, and visible unread badge
  const toggleBtn = page.locator('.teacher-sidebar-toggle');
  await toggleBtn.click();
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.teacher-side-badge')).toBeVisible();
  for (const link of await page.locator('.teacher-side-link').all()) {
    const title = await link.getAttribute('title');
    expect(title && title.length > 0).toBe(true);
    const labelDisplay = await link
      .locator('.teacher-side-label')
      .evaluate((el) => getComputedStyle(el).display);
    expect(labelDisplay).not.toBe('none');
  }

  // Finding 2 & 7: resizing from collapsed desktop to mobile 390px updates aria-expanded,
  // keeps drawer text visible in horizontal rows, sets inert on background, and cleanly hands off to Quick Search
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
  await toggleBtn.click();
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.teacher-sidebar').getByText('Chất lượng giảng dạy')).toBeVisible();
  const drawerNavDirection = await page
    .locator('.teacher-workspace.drawer-open .nav-dock.teacher-nav a')
    .first()
    .evaluate((el) => getComputedStyle(el).flexDirection);
  expect(drawerNavDirection).toBe('row');
  const viewportInert = await page
    .locator('.teacher-viewport')
    .evaluate((el) => (el as HTMLElement).inert);
  expect(viewportInert).toBe(true);

  // Clicking Tìm nhanh inside mobile drawer closes drawer and keeps Tab focus inside search modal
  await page.locator('.teacher-sidebar .teacher-sidebar-search').click();
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(searchDialog).toBeVisible();
  await page.keyboard.press('Tab');
  const focusInSearchModal = await searchDialog.evaluate((el) =>
    el.contains(document.activeElement),
  );
  expect(focusInSearchModal).toBe(true);
  await page.keyboard.press('Escape');
  await expect(searchDialog).toHaveCount(0);

  // Reopen mobile drawer and confirm Escape restores focus to toggle button
  await toggleBtn.click();
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(toggleBtn).toBeFocused();

  // Reopen mobile drawer and confirm clicking the active Lịch dạy link closes the drawer
  await toggleBtn.click();
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
  await page
    .locator('.teacher-sidebar .nav-dock.teacher-nav')
    .getByRole('link', { name: 'Lịch dạy', exact: true })
    .click();
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

  // Zero horizontal page overflow across widths
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(noOverflow, `No horizontal overflow at ${width}px`).toBe(true);
  }
});

test('dense multi-lane schedules, bottom-row popover flip, and teacher subpages remain monochrome and overflow-free', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000110';
  const studentAId = '00000000-0000-4000-8000-000000000121';
  const studentBId = '00000000-0000-4000-8000-000000000122';
  const enrollmentAId = '00000000-0000-4000-8000-000000000131';
  const enrollmentBId = '00000000-0000-4000-8000-000000000132';

  const today = dateKey();
  const mondayKey = (() => {
    const d = new Date(today + 'T00:00:00Z');
    const offset = (d.getUTCDay() + 6) % 7;
    return shiftDay(today, -offset);
  })();
  const mondayMs = Date.parse(midnight(mondayKey));
  const sundayMs = Date.parse(midnight(shiftDay(mondayKey, 6)));

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const makeDenseLesson = (
    id: string,
    studentId: string,
    enrollmentId: string,
    startMs: number,
    endMs: number,
  ): Lesson => ({
    id,
    enrollment_id: enrollmentId,
    teacher_id: teacherId,
    student_id: studentId,
    availability_id: '00000000-0000-4000-8000-000000000161',
    starts_at: new Date(startMs).toISOString(),
    ends_at: new Date(endMs).toISOString(),
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: 'https://meet.google.com/dense-test',
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    has_notes: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  });

  // Dense Monday: two overlapping lessons (09:00-10:00 + 09:30-10:30 -> 2 lanes),
  // plus two adjacent 30m lessons (11:00-11:30 + 11:30-12:00 -> zero overlap),
  // plus a bottom-row Sunday lesson (10:00-11:00) to test live bottom-edge popover flipping.
  const denseLessons: Lesson[] = [
    makeDenseLesson(
      'l-ov1',
      studentAId,
      enrollmentAId,
      mondayMs + 9 * 3_600_000,
      mondayMs + 10 * 3_600_000,
    ),
    makeDenseLesson(
      'l-ov2',
      studentBId,
      enrollmentBId,
      mondayMs + 9.5 * 3_600_000,
      mondayMs + 10.5 * 3_600_000,
    ),
    makeDenseLesson(
      'l-30a',
      studentAId,
      enrollmentAId,
      mondayMs + 11 * 3_600_000,
      mondayMs + 11.5 * 3_600_000,
    ),
    makeDenseLesson(
      'l-30b',
      studentBId,
      enrollmentBId,
      mondayMs + 11.5 * 3_600_000,
      mondayMs + 12 * 3_600_000,
    ),
    makeDenseLesson(
      'l-sun',
      studentAId,
      enrollmentAId,
      sundayMs + 10 * 3_600_000,
      sundayMs + 11 * 3_600_000,
    ),
  ];

  const enrollments: Enrollment[] = [
    {
      id: enrollmentAId,
      student_id: studentAId,
      mentor_id: teacherId,
      course_id: '00000000-0000-4000-8000-000000000151',
      course_title_snapshot: 'IELTS Speaking',
      student_display_name: 'Nguyễn Minh Hà',
      package_units_snapshot: 12,
      onboarding_policy_snapshot: 'flexible',
      onboarding_status: 'not_applicable',
      status: 'active',
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: enrollmentBId,
      student_id: studentBId,
      mentor_id: teacherId,
      course_id: '00000000-0000-4000-8000-000000000152',
      course_title_snapshot: 'Giao tiếp 1-1',
      student_display_name: 'Phạm Quốc Bảo',
      package_units_snapshot: 12,
      onboarding_policy_snapshot: 'flexible',
      onboarding_status: 'not_applicable',
      status: 'active',
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacher });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'tok' } });
    if (path === '/api/v1/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: '2026-11-26T09:00:00Z',
          counts: {
            total: 2,
            active: 2,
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
            student_name: item.student_display_name ?? 'Học viên',
            mentor_id: item.mentor_id,
            course_id: item.course_id,
            course_title: item.course_title_snapshot,
            package_units: item.package_units_snapshot,
            onboarding_policy: item.onboarding_policy_snapshot,
            onboarding_status: item.onboarding_status,
            status: item.status,
            version: item.version,
            available_lesson_units: 10,
            booked_lesson_units: 0,
            completed_lessons_count: 0,
            last_completed_lesson_at: null,
            next_scheduled_lesson_at: null,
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
    if (path === '/api/v1/enrollments')
      return route.fulfill({ json: { items: enrollments, next_cursor: null } });
    if (path === `/api/v1/enrollments/${enrollmentAId}`)
      return route.fulfill({ json: enrollments[0] });
    if (path === `/api/v1/students/${studentAId}`)
      return route.fulfill({
        json: {
          user_id: studentAId,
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
    if (path === `/api/v1/students/${studentBId}`)
      return route.fulfill({
        json: {
          user_id: studentBId,
          display_name: 'Phạm Quốc Bảo',
          email: 'bao@example.invalid',
          phone: null,
          goal: 'Giao tiếp',
          current_level: 'A2',
          notes: null,
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
    if (path === '/api/v1/lessons')
      return route.fulfill({ json: { items: denseLessons, next_cursor: null } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({
        json: {
          items: [
            {
              id: 'notif-1',
              user_id: teacherId,
              kind: 'lesson_booked',
              status: 'delivered',
              title: 'Buổi học mới được đặt',
              body: 'Nguyễn Minh Hà vừa đặt lịch 10:00.',
              lesson_id: 'l-ov1',
              due_at: '2026-11-25T02:00:00Z',
              delivered_at: '2026-11-25T02:00:00Z',
              read_at: null,
              created_at: '2026-11-25T02:00:00Z',
            },
          ],
          next_cursor: null,
          unread_count: 1,
        },
      });
    }
    if (path === '/api/v1/assignments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: 'asgn-1',
              enrollment_id: enrollmentAId,
              title: 'Bài nói IELTS Part 2',
              instructions: 'Ghi âm 2 phút.',
              focus_skill: 'speaking',
              due_at: '2026-12-01T12:00:00Z',
              action_due_at: '2026-12-01T12:00:00Z',
              submission_state: 'not_submitted',
              version: 1,
              created_at: '2026-11-20T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/scheduling/limits') {
      return route.fulfill({
        json: { min_availability_ms: 3_600_000, max_range_ms: 2_592_000_000 },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Dense schedule checks at 1280x760 (short enough so Sunday row sits near bottom edge)
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/teacher');
  await expect(page.getByRole('heading', { name: 'Lịch dạy', exact: true })).toBeVisible();

  // Overlapping lessons on Monday stack into 2 lanes (different Y positions)
  const monBlocks = page.locator('.schedule-track-row').first().locator('.schedule-block');
  await expect(monBlocks).toHaveCount(4);
  const ov1 = await monBlocks.nth(0).boundingBox();
  const ov2 = await monBlocks.nth(1).boundingBox();
  const halfA = await monBlocks.nth(2).boundingBox();
  const halfB = await monBlocks.nth(3).boundingBox();
  expect(ov1 && ov2 && halfA && halfB).toBeTruthy();
  if (ov1 && ov2 && halfA && halfB) {
    expect(ov2.y).toBeGreaterThanOrEqual(ov1.y + ov1.height);
    // Adjacent 30-minute lessons 11:00-11:30 & 11:30-12:00 must not visually overlap
    expect(halfA.x + halfA.width).toBeLessThanOrEqual(halfB.x + 1);
  }

  // Click lowest row's (Sunday) lesson near viewport bottom -> popover flips ABOVE trigger without bottom clipping
  const sunBlock = page.locator('.schedule-track-row').nth(6).locator('.schedule-block').first();
  await sunBlock.scrollIntoViewIfNeeded();
  // Scroll so Sunday block sits near bottom of viewport (~660px)
  await sunBlock.evaluate((el) => {
    const r = el.getBoundingClientRect();
    window.scrollBy(0, r.bottom - (window.innerHeight - 60));
  });
  await sunBlock.click();
  const popover = page.getByRole('dialog', { name: 'Chi tiết nhanh buổi học', exact: true });
  await expect(popover).toBeVisible();
  const sunBox = await sunBlock.boundingBox();
  const popBox = await popover.boundingBox();
  expect(sunBox && popBox).toBeTruthy();
  if (sunBox && popBox) {
    expect(popBox.y + popBox.height).toBeLessThanOrEqual(760);
    expect(popBox.y + popBox.height).toBeLessThanOrEqual(sunBox.y);
  }

  // 2. Teacher subpages semantic color & responsive checks
  await page.goto('/teacher/thong-bao');
  await expect(page.getByRole('heading', { name: 'Thông báo', exact: true })).toBeVisible();
  const unreadBg = await page
    .locator('.notification-unread')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(unreadBg).toBe('rgb(235, 245, 254)'); // scoped teacher --fd-color-sky override (#ebf5fe)

  await page.goto('/teacher/hoc-vien?ho-so=' + enrollmentAId);
  await expect(page.getByRole('heading', { name: 'Hồ sơ học viên', exact: true })).toBeVisible();
  const tileColor = await page
    .locator('.tile-icon')
    .first()
    .evaluate((el) => getComputedStyle(el).color);
  expect(tileColor).toBe('rgb(17, 19, 24)'); // scoped teacher cool charcoal #111318, not default brand navy rgb(13, 28, 77)

  await page.goto('/teacher/gio-ranh');
  await expect(page.getByRole('heading', { name: 'Giờ rảnh', exact: true })).toBeVisible();

  // Verify interface-consistency topbar + nav-dock + zero overflow + no bottom fade overlay across widths
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(noOverflow, `No horizontal overflow on /teacher/gio-ranh at ${width}px`).toBe(true);
    if (width <= 800) {
      const beforeContent = await page
        .locator('.shell-header.teacher-topbar')
        .evaluate((el) => getComputedStyle(el, '::before').content);
      expect(beforeContent).toBe('none');
    }
    const bellBox = await page.locator('.notification-link').boundingBox();
    const accountBox = await page.locator('.account summary').boundingBox();
    expect(bellBox && accountBox).toBeTruthy();
    if (bellBox && accountBox) {
      expect(Math.abs(bellBox.y - accountBox.y)).toBeLessThan(12);
      expect(accountBox.x + accountBox.width).toBeLessThanOrEqual(width + 1);
    }
  }
});

test('phase 1 & phase 2 teacher workspace screens, filters, popover actions, and mobile 5-tab dock work end-to-end', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000210';
  const studentAId = '00000000-0000-4000-8000-000000000221';
  const studentBId = '00000000-0000-4000-8000-000000000222';
  const enrollmentAId = '00000000-0000-4000-8000-000000000231';
  const enrollmentBId = '00000000-0000-4000-8000-000000000232';
  const overdueLessonId = '00000000-0000-4000-8000-000000000241';
  const assignmentId = '00000000-0000-4000-8000-000000000261';
  const aiJobId = '00000000-0000-4000-8000-000000000271';

  const today = dateKey();
  const fixedNowMs = Date.parse(midnight(today)) + 14 * 3_600_000;
  await page.clock.setFixedTime(new Date(fixedNowMs));
  const pastStart = new Date(fixedNowMs - 3 * 3_600_000).toISOString();
  const pastEnd = new Date(fixedNowMs - 2 * 3_600_000).toISOString();

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const overdueLesson: Lesson = {
    id: overdueLessonId,
    enrollment_id: enrollmentAId,
    teacher_id: teacherId,
    student_id: studentAId,
    availability_id: '00000000-0000-4000-8000-000000000251',
    starts_at: pastStart,
    ends_at: pastEnd,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    has_notes: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const enrollments: Enrollment[] = [
    {
      id: enrollmentAId,
      student_id: studentAId,
      mentor_id: teacherId,
      course_id: '00000000-0000-4000-8000-000000000281',
      course_title_snapshot: 'IELTS Writing',
      student_display_name: 'Nguyễn Minh Hà',
      package_units_snapshot: 12,
      onboarding_policy_snapshot: 'diagnostic_required',
      onboarding_status: 'awaiting_diagnostic',
      status: 'active',
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: enrollmentBId,
      student_id: studentBId,
      mentor_id: teacherId,
      course_id: '00000000-0000-4000-8000-000000000282',
      course_title_snapshot: 'Giao tiếp 1-1',
      student_display_name: 'Phạm Quốc Bảo',
      package_units_snapshot: 12,
      onboarding_policy_snapshot: 'flexible',
      onboarding_status: 'ready',
      status: 'closed',
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  const requestedAssignmentsRoles: Array<string | null> = [];
  const requestedAiRoles: Array<string | null> = [];
  const completedPayloads: unknown[] = [];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacher });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'tok' } });
    if (path === '/api/v1/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 1 } });
    if (path === '/api/v1/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: '2026-11-26T09:00:00Z',
          counts: {
            total: 2,
            active: 1,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            due_reassessments: 0,
            awaiting_onboarding: 1,
            closed: 1,
          },
          items: enrollments.map((item) => ({
            enrollment_id: item.id,
            student_id: item.student_id,
            student_name: item.student_display_name ?? 'Học viên',
            mentor_id: item.mentor_id,
            course_id: item.course_id,
            course_title: item.course_title_snapshot,
            package_units: item.package_units_snapshot,
            onboarding_policy: item.onboarding_policy_snapshot,
            onboarding_status: item.onboarding_status,
            status: item.status,
            version: item.version,
            available_lesson_units: 10,
            booked_lesson_units: 0,
            completed_lessons_count: 0,
            last_completed_lesson_at: null,
            next_scheduled_lesson_at: null,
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
    if (path === '/api/v1/enrollments')
      return route.fulfill({ json: { items: enrollments, next_cursor: null } });
    if (path === `/api/v1/enrollments/${enrollmentAId}`)
      return route.fulfill({ json: enrollments[0] });
    if (path === `/api/v1/enrollments/${enrollmentBId}`)
      return route.fulfill({ json: enrollments[1] });
    if (path === '/api/v1/reassessment-checkpoints')
      return route.fulfill({ json: { items: [], next_cursor: null } });
    if (path === '/api/v1/teacher-availabilities')
      return route.fulfill({ json: { items: [], next_cursor: null } });
    if (path === '/api/v1/scheduling/limits')
      return route.fulfill({
        json: { min_availability_ms: 3_600_000, max_range_ms: 2_592_000_000 },
      });
    if (path === '/api/v1/lessons')
      return route.fulfill({ json: { items: [overdueLesson], next_cursor: null } });
    if (path === `/api/v1/lessons/${overdueLessonId}`) {
      await route.fulfill({
        json: {
          ...overdueLesson,
          actions: {
            can_reschedule: true,
            cancellation: 'release',
            reason_max_length: 500,
          },
        },
      });
      return;
    }
    if (path === `/api/v1/lessons/${overdueLessonId}/learning-goals`) {
      await route.fulfill({
        json: {
          items: [],
          available_items: [],
          can_edit: false,
          version: 1,
        },
      });
      return;
    }
    if (path === `/api/v1/lessons/${overdueLessonId}/completions` && req.method() === 'POST') {
      completedPayloads.push(req.postDataJSON());
      return route.fulfill({
        json: { ...overdueLesson, status: 'completed', version: 2, ended_at: pastEnd },
      });
    }
    if (path === '/api/v1/teacher/dashboard') {
      return route.fulfill({
        json: {
          today,
          as_of: new Date(fixedNowMs).toISOString(),
          counts: {
            active_students: 1,
            active_enrollments: 1,
            lessons_today: 1,
            overdue_lessons: 1,
            missing_meeting_links: 1,
            pending_grading: 1,
            awaiting_onboarding: 1,
            due_reassessments: 0,
            pending_ai_jobs: 1,
          },
          lessons_today: {
            count: 1,
            items: [
              {
                id: overdueLessonId,
                enrollment_id: enrollmentAId,
                student_id: studentAId,
                student_name: 'Nguyễn Minh Hà',
                course_title: 'IELTS Writing',
                starts_at: pastStart,
                ends_at: pastEnd,
                status: 'scheduled',
                lesson_kind: 'regular',
                meeting_url: null,
                has_notes: false,
              },
            ],
          },
          overdue_lessons: {
            count: 1,
            items: [
              {
                id: overdueLessonId,
                enrollment_id: enrollmentAId,
                student_id: studentAId,
                student_name: 'Nguyễn Minh Hà',
                course_title: 'IELTS Writing',
                starts_at: pastStart,
                ends_at: pastEnd,
                status: 'scheduled',
                lesson_kind: 'regular',
                meeting_url: null,
                has_notes: false,
              },
            ],
          },
          missing_meeting_link_lessons: {
            count: 1,
            items: [
              {
                id: overdueLessonId,
                enrollment_id: enrollmentAId,
                student_id: studentAId,
                student_name: 'Nguyễn Minh Hà',
                course_title: 'IELTS Writing',
                starts_at: pastStart,
                ends_at: pastEnd,
                status: 'scheduled',
                lesson_kind: 'regular',
                meeting_url: null,
                has_notes: false,
              },
            ],
          },
          pending_grading_assignments: {
            count: 1,
            items: [
              {
                id: assignmentId,
                enrollment_id: enrollmentAId,
                student_id: studentAId,
                student_name: 'Nguyễn Minh Hà',
                course_title: 'IELTS Writing',
                title: 'Essay Task 2',
                focus_skill: 'writing',
                due_at: pastEnd,
                action_due_at: pastEnd,
                submitted_at: pastEnd,
              },
            ],
          },
          awaiting_onboarding_enrollments: {
            count: 1,
            items: [
              {
                enrollment_id: enrollmentAId,
                student_id: studentAId,
                student_name: 'Nguyễn Minh Hà',
                course_title: 'IELTS Writing',
                onboarding_status: 'awaiting_diagnostic',
                created_at: '2026-01-01T00:00:00Z',
              },
            ],
          },
          due_reassessments: { count: 0, items: [] },
          pending_ai_jobs: {
            count: 1,
            items: [
              {
                id: aiJobId,
                enrollment_id: enrollmentAId,
                student_id: studentAId,
                student_name: 'Nguyễn Minh Hà',
                course_title: 'IELTS Writing',
                task_kind: 'writing_review',
                status: 'succeeded',
                created_at: pastEnd,
              },
            ],
          },
        },
      });
    }
    if (path === '/api/v1/assignments') {
      requestedAssignmentsRoles.push(url.searchParams.get('role'));
      return route.fulfill({
        json: {
          items: [
            {
              id: assignmentId,
              enrollment_id: enrollmentAId,
              teacher_id: teacherId,
              lesson_id: null,
              title: 'Essay Task 2',
              instructions: 'Write 250 words',
              focus_skill: 'writing',
              due_at: pastEnd,
              action_due_at: pastEnd,
              submission_state: 'submitted',
              latest_submission_text: 'Sample essay',
              latest_submission_at: pastEnd,
              revision_due_at: null,
              feedback: null,
              reviewed_at: null,
              version: 1,
              created_at: pastStart,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/ai-jobs') {
      requestedAiRoles.push(url.searchParams.get('role'));
      return route.fulfill({
        json: {
          items: [
            {
              id: aiJobId,
              task_kind: 'writing_review',
              status: 'succeeded',
              enrollment_id: enrollmentAId,
              input_payload: {
                assignment: { id: assignmentId, title: 'Essay Task 2' },
              },
              model_name: 'gpt-test',
              prompt_version: 'v1',
              input_stale: false,
              output: null,
              decision: null,
              error_code: null,
              created_at: pastEnd,
              completed_at: pastEnd,
            },
          ],
          next_cursor: null,
          used_today: 1,
          daily_limit: 20,
          execution_mode: 'fixture',
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Status filter + inline popover CompletionForm
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/teacher');
  await page.getByLabel('Lọc theo trạng thái', { exact: true }).selectOption('needs_attention');
  await expect(page).toHaveURL(/trang-thai=needs_attention/);
  await page.locator('.schedule-block').first().click();
  const popover = page.getByRole('dialog', { name: 'Chi tiết nhanh buổi học', exact: true });
  await expect(popover).toBeVisible();
  await popover.getByRole('button', { name: 'Xác nhận kết thúc', exact: true }).click();
  const completionDialog = page.getByRole('dialog', {
    name: 'Xác nhận kết thúc buổi học',
    exact: true,
  });
  await expect(completionDialog).toBeVisible();
  await completionDialog
    .getByLabel('Tổng kết buổi học', { exact: true })
    .fill('Hoàn thành tốt nội dung buổi học.');
  await completionDialog.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
  await expect(
    page.getByText('Đã xác nhận buổi học. Số buổi đã được cập nhật.', { exact: true }),
  ).toBeVisible();
  expect(completedPayloads.length).toBe(1);

  // 2. Today hub (/teacher/hom-nay)
  await page.goto('/teacher/hom-nay');
  await expect(page.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
  await expect(page.getByText('Essay Task 2', { exact: true })).toBeVisible();

  // 3. Roster (/teacher/hoc-vien without ?ho-so=)
  await page.goto('/teacher/hoc-vien');
  await expect(page.getByRole('heading', { name: 'Học viên', exact: true })).toBeVisible();
  await expect(page.getByText('Nguyễn Minh Hà', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /^Đã kết thúc/ }).click();
  await expect(page.getByText('Phạm Quốc Bảo', { exact: true })).toBeVisible();

  // 4. Assignments inbox (/teacher/bai-tap)
  await page.goto('/teacher/bai-tap');
  await expect(page.getByRole('heading', { name: 'Bài tập', exact: true })).toBeVisible();
  await expect(page.getByText('Essay Task 2', { exact: true })).toBeVisible();
  expect(requestedAssignmentsRoles).toContain('teacher');

  // 5. AI Jobs (/teacher/tac-vu-ai)
  await page.goto('/teacher/tac-vu-ai');
  await expect(page.getByRole('heading', { name: 'Trợ lý AI', exact: true })).toBeVisible();
  await expect(
    page.getByText('Gợi ý chấm bài viết · Nguyễn Minh Hà', { exact: true }),
  ).toBeVisible();
  expect(requestedAiRoles).toContain('teacher');

  // 6. Lesson history (/teacher/lich-su-buoi-hoc) + mobile 320px 5-tab nav-dock touch targets & zero overflow
  await page.goto('/teacher/lich-su-buoi-hoc');
  await expect(page.getByRole('heading', { name: 'Lịch sử buổi dạy', exact: true })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 844 });
  const navLinks = page.locator('.nav-dock.teacher-nav a');
  await expect(navLinks).toHaveCount(5);
  for (const link of await navLinks.all()) {
    const box = await link.boundingBox();
    expect(box && box.width >= 44 && box.height >= 44, 'Mobile 320px nav link >= 44x44px').toBe(
      true,
    );
  }
  const noOverflow320 = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(noOverflow320).toBe(true);

  // 7. Teacher Dark Mode toggle, persistence, computed background, and zero overflow
  const themeBtn = page.locator('.teacher-theme-toggle');
  await expect(themeBtn).toBeVisible();
  const themeBox = await themeBtn.boundingBox();
  expect(themeBox && themeBox.width >= 44 && themeBox.height >= 44, 'Theme button >= 44x44px').toBe(
    true,
  );
  await expect(themeBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.teacher-workspace')).toHaveAttribute('data-theme', 'light');

  await themeBtn.click();
  await expect(themeBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.teacher-workspace')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => document.documentElement.dataset.teacherTheme)).toBe('dark');
  expect(await page.evaluate(() => localStorage.getItem('fluentduo:teacher-theme'))).toBe('dark');
  const darkViewportBg = await page
    .locator('.teacher-viewport')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(darkViewportBg).toBe('rgb(18, 18, 18)');
  const darkNoOverflow320 = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(darkNoOverflow320).toBe(true);

  await page.reload();
  await expect(page.locator('.teacher-workspace')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/teacher');
  await expect(page.locator('.nav-dock.teacher-nav a[aria-current="page"]')).toHaveCSS(
    'background-color',
    'rgb(245, 245, 245)',
  );
  await expect(page.locator('.nav-dock.teacher-nav a[aria-current="page"] svg')).toHaveCSS(
    'color',
    'rgb(20, 20, 20)',
  );
  await themeBtn.click();
  await expect(page.locator('.teacher-workspace')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => localStorage.getItem('fluentduo:teacher-theme'))).toBe('light');
});

test('inline reschedule/cancel modals, closed enrollment locks, lesson-linked assignments, booked availability warnings, and 320px Phase 2 overflow', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000310';
  const studentAId = '00000000-0000-4000-8000-000000000321';
  const studentBId = '00000000-0000-4000-8000-000000000322';
  const enrollmentAId = '00000000-0000-4000-8000-000000000331';
  const enrollmentClosedId = '00000000-0000-4000-8000-000000000332';
  const availId = '00000000-0000-4000-8000-000000000351';
  const lessonId = '00000000-0000-4000-8000-000000000341';

  const today = dateKey();
  const futureDay = shiftDay(today, 2);
  const futureMid = Date.parse(midnight(futureDay));
  const lessonStart = new Date(futureMid + 10 * 3_600_000).toISOString();
  const lessonEnd = new Date(futureMid + 11 * 3_600_000).toISOString();
  const slotStart = new Date(futureMid + 14 * 3_600_000).toISOString();
  const slotEnd = new Date(futureMid + 15 * 3_600_000).toISOString();
  const earliestSlot = new Date(Date.parse(midnight(today)) + 9 * 3_600_000).toISOString();
  const latestSlot = new Date(
    Date.parse(midnight(shiftDay(today, 14))) + 20 * 3_600_000,
  ).toISOString();

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const lesson: Lesson = {
    id: lessonId,
    enrollment_id: enrollmentAId,
    teacher_id: teacherId,
    student_id: studentAId,
    availability_id: availId,
    starts_at: lessonStart,
    ends_at: lessonEnd,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'diagnostic',
    meeting_url: 'https://meet.google.com/diag-room',
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    rescheduled_from_id: null,
    reschedule_count: 1,
    series_id: null,
    has_notes: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  const enrollments: Enrollment[] = [
    {
      id: enrollmentAId,
      student_id: studentAId,
      mentor_id: teacherId,
      course_id: '00000000-0000-4000-8000-000000000381',
      course_title_snapshot: 'IELTS Intensive',
      student_display_name: 'Nguyễn Minh Hà',
      package_units_snapshot: 12,
      onboarding_policy_snapshot: 'diagnostic_required',
      onboarding_status: 'awaiting_diagnostic',
      status: 'active',
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: enrollmentClosedId,
      student_id: studentBId,
      mentor_id: teacherId,
      course_id: '00000000-0000-4000-8000-000000000382',
      course_title_snapshot: 'Business English',
      student_display_name: 'Phạm Quốc Bảo',
      package_units_snapshot: 12,
      onboarding_policy_snapshot: 'flexible',
      onboarding_status: 'ready',
      status: 'closed',
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  const rescheduledPayloads: unknown[] = [];
  const cancelledPayloads: unknown[] = [];
  let createdCount = 0;
  let lessonAssignmentsAttempts = 0;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacher });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'tok' } });
    if (path === '/api/v1/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/api/v1/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: '2026-11-26T09:00:00Z',
          counts: {
            total: 2,
            active: 1,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            due_reassessments: 0,
            awaiting_onboarding: 1,
            closed: 1,
          },
          items: enrollments.map((item) => ({
            enrollment_id: item.id,
            student_id: item.student_id,
            student_name: item.student_display_name ?? 'Học viên',
            mentor_id: item.mentor_id,
            course_id: item.course_id,
            course_title: item.course_title_snapshot,
            package_units: item.package_units_snapshot,
            onboarding_policy: item.onboarding_policy_snapshot,
            onboarding_status: item.onboarding_status,
            status: item.status,
            version: item.version,
            available_lesson_units: 10,
            booked_lesson_units: 0,
            completed_lessons_count: 0,
            last_completed_lesson_at: null,
            next_scheduled_lesson_at: null,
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
    if (path === '/api/v1/enrollments')
      return route.fulfill({ json: { items: enrollments, next_cursor: null } });
    if (path === `/api/v1/enrollments/${enrollmentAId}`)
      return route.fulfill({ json: enrollments[0] });
    if (path === `/api/v1/enrollments/${enrollmentClosedId}`)
      return route.fulfill({ json: enrollments[1] });
    if (path === `/api/v1/students/${studentAId}`)
      return route.fulfill({
        json: {
          user_id: studentAId,
          display_name: 'Nguyễn Minh Hà',
          contact: null,
          target_description: 'IELTS 7.0',
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
    if (path === `/api/v1/students/${studentBId}`)
      return route.fulfill({
        json: {
          user_id: studentBId,
          display_name: 'Phạm Quốc Bảo',
          contact: null,
          target_description: 'Giao tiếp',
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
    if (path === '/api/v1/teachers') {
      return route.fulfill({
        json: {
          items: [
            {
              id: teacherId,
              display_name: 'Trần Lan',
              bio: 'IELTS Mentor',
              timezone: 'Asia/Ho_Chi_Minh',
              created_at: '2026-01-01T00:00:00Z',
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
            availability_id: availId,
            teacher_id: teacherId,
            starts_at: slotStart,
            ends_at: slotEnd,
          },
        ],
      });
    }
    if (path === '/api/v1/lessons')
      return route.fulfill({ json: { items: [lesson], next_cursor: null } });
    if (path === `/api/v1/lessons/${lessonId}`) {
      return route.fulfill({
        json: {
          ...lesson,
          meeting_url: 'https://meet.google.com/updated-room',
          actions: {
            cancellation: 'release',
            can_reschedule: true,
            reschedule_block: null,
            reschedule_limit: null,
            reschedule_notice_hours: null,
            reschedule_teacher_id: teacherId,
            can_edit_meeting: true,
            reason_max_length: 500,
            earliest_slot: earliestSlot,
            latest_slot: latestSlot,
          },
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/reschedules` && req.method() === 'POST') {
      rescheduledPayloads.push(req.postDataJSON());
      return route.fulfill({
        status: 201,
        json: { ...lesson, starts_at: slotStart, ends_at: slotEnd, version: 2 },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/cancellations` && req.method() === 'POST') {
      cancelledPayloads.push(req.postDataJSON());
      return route.fulfill({
        json: { ...lesson, status: 'cancelled', cancellation_policy: 'refundable', version: 2 },
      });
    }
    if (path === '/api/v1/teacher-availabilities') {
      return route.fulfill({
        json: {
          items: [
            {
              id: availId,
              teacher_id: teacherId,
              starts_at: new Date(futureMid + 9 * 3_600_000).toISOString(),
              ends_at: new Date(futureMid + 16 * 3_600_000).toISOString(),
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentAId}/teaching-context`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentAId,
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
    if (path === `/api/v1/enrollments/${enrollmentClosedId}/teaching-context`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/api/v1/enrollments/${enrollmentAId}/ai-consent`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentAId,
          allowed: false,
          explicitly_set: false,
          can_update: false,
          version: 0,
          default_policy: 'required',
          ai_enabled: false,
          updated_at: null,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/agenda`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          focus_prompt: '',
          warmup_tasks: '',
          student_questions: '',
          version: 0,
          can_edit: true,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/learning-goals`) {
      return route.fulfill({
        json: { items: [], available_items: [], can_edit: false, version: 1 },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/notes`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === '/api/v1/assignments' && req.method() === 'POST') {
      createdCount += 1;
      const body = req.postDataJSON() as {
        enrollment_id: string;
        lesson_id?: string;
        title: string;
        instructions: string;
        focus_skill?: 'speaking' | 'writing' | 'listening' | 'reading';
        due_at: string;
      };
      return route.fulfill({
        status: 201,
        json: {
          id: `00000000-0000-4000-8000-00000000039${createdCount}`,
          enrollment_id: body.enrollment_id,
          lesson_id: body.lesson_id ?? null,
          teacher_id: teacherId,
          focus_skill: body.focus_skill ?? null,
          title: body.title,
          instructions: body.instructions,
          due_at: body.due_at,
          action_due_at: body.due_at,
          submission_state: 'not_submitted',
          version: 1,
          created_at: new Date().toISOString(),
        },
      });
    }
    if (path === '/api/v1/assignments') {
      if (url.searchParams.get('lesson_id') === lessonId) {
        lessonAssignmentsAttempts += 1;
        if (lessonAssignmentsAttempts === 1) {
          return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
        }
      }
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000390',
              enrollment_id: enrollmentAId,
              lesson_id: lessonId,
              teacher_id: teacherId,
              focus_skill: 'speaking',
              title: 'Bài tập gắn buổi học cũ',
              instructions: 'Luyện trả lời Part 1.',
              due_at: latestSlot,
              action_due_at: latestSlot,
              submission_state: 'not_submitted',
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentClosedId}/reassessment-checkpoints`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, measurement_options: [], can_manage: false },
      });
    }
    if (path === '/api/v1/teacher/dashboard') {
      return route.fulfill({
        json: {
          today,
          as_of: new Date().toISOString(),
          counts: {
            active_students: 1,
            active_enrollments: 1,
            lessons_today: 0,
            overdue_lessons: 0,
            missing_meeting_links: 0,
            pending_grading: 0,
            awaiting_onboarding: 1,
            due_reassessments: 0,
            pending_ai_jobs: 0,
          },
          lessons_today: { count: 0, items: [] },
          overdue_lessons: { count: 0, items: [] },
          missing_meeting_link_lessons: { count: 0, items: [] },
          pending_grading_assignments: { count: 0, items: [] },
          awaiting_onboarding_enrollments: { count: 0, items: [] },
          due_reassessments: { count: 0, items: [] },
          pending_ai_jobs: { count: 0, items: [] },
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Popover uses refreshed lesson + Inline RescheduleModal & Cancel Modal from LessonDetailPopover
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/teacher?ngay=' + futureDay);
  await page.locator('.schedule-block').first().click();
  const popover = page.getByRole('dialog', { name: 'Chi tiết nhanh buổi học', exact: true });
  await expect(popover).toBeVisible();
  await expect(popover.locator('.lesson-popover-ext')).toHaveAttribute(
    'href',
    'https://meet.google.com/updated-room',
  );
  await popover.getByRole('button', { name: 'Sửa link', exact: true }).click();
  await expect(page.getByRole('textbox')).toHaveValue('https://meet.google.com/updated-room');
  await page.keyboard.press('Escape');
  await page.locator('.schedule-block').first().click();
  await expect(popover).toBeVisible();
  await popover.getByRole('button', { name: 'Đổi giờ học', exact: true }).click();
  const rescheduleDialog = page.getByRole('dialog', { name: 'Đổi giờ học', exact: true });
  await expect(rescheduleDialog).toBeVisible();
  await rescheduleDialog
    .getByRole('group', { name: 'Khung giờ đổi lịch' })
    .locator('button')
    .first()
    .click();
  await rescheduleDialog.getByLabel('Lý do đổi giờ', { exact: true }).fill('Đổi sang buổi chiều');
  await rescheduleDialog.getByRole('button', { name: 'Xác nhận đổi giờ', exact: true }).click();
  await expect(page.getByText('Đã đổi giờ học sang lịch mới.', { exact: true })).toBeVisible();
  expect(rescheduledPayloads.length).toBe(1);

  await page.locator('.schedule-block').first().click();
  await expect(popover).toBeVisible();
  await popover.getByRole('button', { name: 'Hủy buổi học', exact: true }).click();
  const cancelDialog = page.getByRole('dialog', { name: 'Hủy buổi học', exact: true });
  await expect(cancelDialog).toBeVisible();
  await cancelDialog.getByLabel('Lý do hủy', { exact: true }).fill('Học viên bận đột xuất');
  await cancelDialog.getByRole('button', { name: 'Xác nhận hủy buổi học', exact: true }).click();
  await expect(
    page.getByText('Đã hủy buổi học và trả lại một buổi cho học viên.', { exact: true }),
  ).toBeVisible();
  expect(cancelledPayloads.length).toBe(1);

  // 2. Active onboarding banner on StudentFile + closed enrollment locks on StudentFile & Assessments
  await page.goto('/teacher/hoc-vien?ho-so=' + enrollmentAId);
  await expect(
    page.getByText('Học viên cần hoàn tất đánh giá đầu vào trước khi kích hoạt lộ trình học tập.'),
  ).toBeVisible();

  await page.goto('/teacher/hoc-vien?ho-so=' + enrollmentClosedId);
  await expect(page.getByRole('heading', { name: 'Hồ sơ học viên', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Giao bài tập', exact: true })).toHaveCount(0);

  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentClosedId);
  await expect(
    page.getByText('Hồ sơ đã kết thúc nên không thể ghi nhận hoặc chỉnh sửa đánh giá.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thêm đánh giá', exact: true })).toHaveCount(0);

  // 3. TeacherLesson stays usable if assignments fail initially, then recovers on Retry + badges & multiple assignments
  await page.goto('/teacher/buoi-hoc/' + lessonId);
  await expect(page.getByRole('link', { name: 'Xem hồ sơ học viên', exact: true })).toBeVisible();
  await expect(page.getByText('Đánh giá đầu vào', { exact: true })).toBeVisible();
  await expect(page.getByText('Đã đổi lịch 1 lần', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Chưa có bài tập nào gắn với buổi học này.', { exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByText('Bài tập gắn buổi học cũ', { exact: true })).toBeVisible();

  const dueLocal = `${shiftDay(today, 5)}T18:00`;
  for (const title of ['Bài tập sau buổi 1', 'Bài tập sau buổi 2']) {
    await page.getByRole('button', { name: 'Giao bài tập cho buổi học', exact: true }).click();
    const assignDialog = page.getByRole('dialog', { name: 'Giao bài tập', exact: true });
    await assignDialog.getByLabel('Tên bài tập', { exact: true }).fill(title);
    await assignDialog.getByLabel('Yêu cầu', { exact: true }).fill('Hoàn thành trước buổi tới.');
    await assignDialog.getByLabel('Hạn nộp', { exact: true }).fill(dueLocal);
    await assignDialog.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    await expect(page.getByText('Đã giao bài tập cho buổi học.', { exact: true })).toBeVisible();
  }
  await expect(page.getByText('Bài tập sau buổi 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Bài tập sau buổi 2', { exact: true })).toBeVisible();

  // 4. TeacherAvailability booked-lesson badge & warning notice in delete modal
  await page.goto('/teacher/gio-ranh?tuan=' + futureDay);
  await expect(page.getByText('Có 1 buổi học', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Xóa giờ rảnh', exact: true }).first().click();
  await expect(
    page.getByText('Khung giờ này đang có 1 buổi học nên hệ thống sẽ giữ lại để bảo vệ lịch học.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Giữ khung giờ', exact: true }).click();

  // 5. All Phase 2 pages stay overflow-free at 320px width
  await page.setViewportSize({ width: 320, height: 844 });
  for (const route of [
    '/teacher/hom-nay',
    '/teacher/hoc-vien',
    '/teacher/bai-tap',
    '/teacher/tac-vu-ai',
    '/teacher/lich-su-buoi-hoc',
  ]) {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(noOverflow, `No horizontal overflow on ${route} at 320px`).toBe(true);
  }
});

test('PR #21 regressions: decoupled availability retry, non-mentored course filter, slow AI job polling, and onboarding roster invalidation', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000000210';
  const studentMentoredId = '00000000-0000-4000-8000-000000000221';
  const studentSubstituteId = '00000000-0000-4000-8000-000000000222';
  const enrollmentMentoredId = '00000000-0000-4000-8000-000000000231';
  const enrollmentSubstituteId = '00000000-0000-4000-8000-000000000232';
  const assessmentId = '00000000-0000-4000-8000-000000000241';
  const planId = '00000000-0000-4000-8000-000000000251';
  const aiJobId = '00000000-0000-4000-8000-000000000261';

  const today = dateKey();
  const todayMidnightMs = Date.parse(midnight(today));

  const teacher: User = {
    id: teacherId,
    display_name: 'Trần Lan',
    email: 'teacher-reg@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  let failAvailabilities = true;
  let assessmentPublished = false;
  let planPublished = false;
  let onboardingStatus: Enrollment['onboarding_status'] = 'awaiting_diagnostic';
  let enrollmentsFetchCount = 0;
  let aiJobPollCount = 0;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') {
      await route.fulfill({ json: teacher });
      return;
    }
    if (path === '/api/v1/auth/csrf') {
      await route.fulfill({ json: { csrf_token: 'reg-csrf' } });
      return;
    }
    if (path === '/api/v1/notifications') {
      await route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
      return;
    }
    if (path === '/api/v1/teacher/roster') {
      enrollmentsFetchCount += 1;
      await route.fulfill({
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
            awaiting_onboarding: onboardingStatus === 'ready' ? 0 : 1,
            closed: 0,
          },
          items: [
            {
              enrollment_id: enrollmentMentoredId,
              student_id: studentMentoredId,
              student_name: 'Nguyễn Minh Hà',
              mentor_id: teacherId,
              course_id: '00000000-0000-4000-8000-000000000271',
              course_title: 'IELTS Speaking',
              package_units: 12,
              onboarding_policy: 'diagnostic_required',
              onboarding_status: onboardingStatus,
              status: 'active',
              version: 1,
              available_lesson_units: 10,
              booked_lesson_units: 1,
              completed_lessons_count: 0,
              last_completed_lesson_at: null,
              next_scheduled_lesson_at: null,
              days_since_last_lesson: null,
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              risk_flags: [],
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
        },
      });
      return;
    }
    if (path === '/api/v1/enrollments') {
      await route.fulfill({
        json: {
          items: [
            {
              id: enrollmentMentoredId,
              student_id: studentMentoredId,
              mentor_id: teacherId,
              course_id: '00000000-0000-4000-8000-000000000271',
              course_title_snapshot: 'IELTS Speaking',
              package_units_snapshot: 12,
              onboarding_policy_snapshot: 'diagnostic_required',
              onboarding_status: onboardingStatus,
              status: 'active',
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
      return;
    }
    if (path === `/api/v1/enrollments/${enrollmentMentoredId}`) {
      await route.fulfill({
        json: {
          id: enrollmentMentoredId,
          student_id: studentMentoredId,
          mentor_id: teacherId,
          course_id: '00000000-0000-4000-8000-000000000271',
          course_title_snapshot: 'IELTS Speaking',
          package_units_snapshot: 12,
          onboarding_policy_snapshot: 'diagnostic_required',
          onboarding_status: onboardingStatus,
          status: 'active',
          version: 1,
          created_at: '2026-01-01T00:00:00Z',
        },
      });
      return;
    }
    if (path === `/api/v1/students/${studentMentoredId}`) {
      await route.fulfill({
        json: {
          user_id: studentMentoredId,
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
      return;
    }
    if (path === `/api/v1/students/${studentSubstituteId}`) {
      await route.fulfill({
        json: {
          user_id: studentSubstituteId,
          display_name: 'Hoàng Gia Hưng',
          email: 'hung@example.invalid',
          phone: null,
          goal: 'Business English',
          current_level: 'B2',
          notes: null,
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
      return;
    }
    if (path === '/api/v1/teacher-availabilities') {
      if (failAvailabilities) {
        await route.fulfill({
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', message: 'Availability backend unavailable' },
        });
        return;
      }
      await route.fulfill({
        json: {
          items: [
            {
              id: 'avail-recovered',
              teacher_id: teacherId,
              starts_at: new Date(todayMidnightMs + 9 * 3_600_000).toISOString(),
              ends_at: new Date(todayMidnightMs + 12 * 3_600_000).toISOString(),
              version: 1,
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
      return;
    }
    if (path === '/api/v1/lessons') {
      const lessons: Lesson[] = [
        {
          id: '00000000-0000-4000-8000-000000000281',
          enrollment_id: enrollmentMentoredId,
          teacher_id: teacherId,
          student_id: studentMentoredId,
          availability_id: 'avail-recovered',
          starts_at: new Date(todayMidnightMs + 10 * 3_600_000).toISOString(),
          ends_at: new Date(todayMidnightMs + 11 * 3_600_000).toISOString(),
          duration_minutes: 60,
          status: 'scheduled',
          lesson_kind: 'regular',
          meeting_url: 'https://meet.google.com/aaa-bbbb-ccc',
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
        },
        {
          id: '00000000-0000-4000-8000-000000000282',
          enrollment_id: enrollmentSubstituteId,
          teacher_id: teacherId,
          student_id: studentSubstituteId,
          availability_id: 'avail-recovered',
          starts_at: new Date(todayMidnightMs + 14 * 3_600_000).toISOString(),
          ends_at: new Date(todayMidnightMs + 15 * 3_600_000).toISOString(),
          duration_minutes: 60,
          status: 'scheduled',
          lesson_kind: 'regular',
          meeting_url: 'https://meet.google.com/ddd-eeee-fff',
          cancellation_policy: null,
          cancellation_reason: null,
          cancelled_at: null,
          ended_at: null,
          rescheduled_from_id: null,
          reschedule_count: 0,
          series_id: null,
          has_notes: false,
          course_title_snapshot: 'Tiếng Anh Thương Mại',
          version: 1,
          created_at: '2026-01-01T00:00:00Z',
        },
      ];
      await route.fulfill({ json: { items: lessons, next_cursor: null } });
      return;
    }
    if (path === '/api/v1/ai-jobs') {
      aiJobPollCount += 1;
      if (aiJobPollCount >= 2) {
        await new Promise((resolve) => setTimeout(resolve, 1750));
      }
      await route.fulfill({
        json: {
          execution_mode: 'live',
          used_today: 1,
          daily_limit: 20,
          items: [
            {
              id: aiJobId,
              task_kind: 'assignment_suggestion',
              status: aiJobPollCount === 1 ? 'running' : 'succeeded',
              enrollment_id: enrollmentMentoredId,
              input_payload: {},
              model_name: 'gpt-4o-mini',
              prompt_version: 'v1',
              input_stale: false,
              output: null,
              decision: null,
              error_code: null,
              created_at: '2026-01-01T00:00:00Z',
              completed_at: aiJobPollCount === 1 ? null : '2026-01-01T00:00:05Z',
            },
          ],
          next_cursor: null,
        },
      });
      return;
    }
    if (path === '/api/v1/assessments') {
      await route.fulfill({
        json: {
          items: [
            {
              id: assessmentId,
              enrollment_id: enrollmentMentoredId,
              author_id: teacherId,
              rubric_version: 'internal-v1',
              status: assessmentPublished ? 'published' : 'draft',
              supersedes_id: null,
              comment: 'Baseline draft',
              scores: [
                { skill: 'listening', score: 60, rubric_criteria: [], rationale: 'Good' },
                { skill: 'speaking', score: 60, rubric_criteria: [], rationale: 'Good' },
                { skill: 'reading', score: 60, rubric_criteria: [], rationale: 'Good' },
                { skill: 'writing', score: 60, rubric_criteria: [], rationale: 'Good' },
              ],
              version: assessmentPublished ? 2 : 1,
              assessed_at: '2026-01-01T00:00:00Z',
              created_at: '2026-01-01T00:00:00Z',
              published_at: assessmentPublished ? '2026-01-01T01:00:00Z' : null,
            },
          ],
          next_cursor: null,
        },
      });
      return;
    }
    if (path === `/api/v1/assessments/${assessmentId}/publications` && req.method() === 'POST') {
      assessmentPublished = true;
      onboardingStatus = 'awaiting_plan';
      await route.fulfill({
        json: {
          id: assessmentId,
          enrollment_id: enrollmentMentoredId,
          author_id: teacherId,
          rubric_version: 'internal-v1',
          status: 'published',
          supersedes_id: null,
          comment: 'Baseline draft',
          scores: [
            { skill: 'listening', score: 60, rubric_criteria: [], rationale: 'Good' },
            { skill: 'speaking', score: 60, rubric_criteria: [], rationale: 'Good' },
            { skill: 'reading', score: 60, rubric_criteria: [], rationale: 'Good' },
            { skill: 'writing', score: 60, rubric_criteria: [], rationale: 'Good' },
          ],
          version: 2,
          assessed_at: '2026-01-01T00:00:00Z',
          created_at: '2026-01-01T00:00:00Z',
          published_at: '2026-01-01T01:00:00Z',
        },
      });
      return;
    }
    if (path === `/api/v1/enrollments/${enrollmentMentoredId}/learning-plans`) {
      await route.fulfill({
        json: {
          items: [
            {
              id: planId,
              enrollment_id: enrollmentMentoredId,
              revision: 1,
              status: planPublished ? 'published' : 'draft',
              goal: 'IELTS 7.0 in 12 weeks',
              items: [
                {
                  id: '00000000-0000-4000-8000-000000000259',
                  sequence_no: 1,
                  skill: 'speaking',
                  objective: 'Part 2 fluency',
                  target_score: 70,
                  target_date: null,
                  goal_requirement: null,
                },
              ],
              base_plan_id: null,
              version: planPublished ? 2 : 1,
              created_at: '2026-01-01T00:00:00Z',
              published_at: planPublished ? '2026-01-01T02:00:00Z' : null,
            },
          ],
          next_cursor: null,
        },
      });
      return;
    }
    if (path === `/api/v1/learning-plans/${planId}/stage-progress`) {
      await route.fulfill({
        json: {
          plan_id: planId,
          revision: 1,
          as_of_date: today,
          prior_completed_count: 0,
          suggested_mode: null,
          summary: {
            total: 1,
            not_started: 1,
            in_progress: 0,
            completed: 0,
            overdue: 0,
            completion_percent: 0,
          },
          items: [
            {
              item_id: '00000000-0000-4000-8000-000000000259',
              sequence_no: 1,
              skill: 'speaking',
              objective: 'Part 2 fluency',
              stage_status: 'not_started',
              qualifying_evidence_count: 0,
              goal_requirement: null,
            },
          ],
        },
      });
      return;
    }
    if (path === `/api/v1/learning-plans/${planId}/publications` && req.method() === 'POST') {
      planPublished = true;
      onboardingStatus = 'ready';
      await route.fulfill({
        json: {
          id: planId,
          enrollment_id: enrollmentMentoredId,
          revision: 1,
          status: 'published',
          goal: 'IELTS 7.0 in 12 weeks',
          items: [
            {
              id: '00000000-0000-4000-8000-000000000259',
              sequence_no: 1,
              skill: 'speaking',
              objective: 'Part 2 fluency',
              target_score: 70,
              target_date: null,
              goal_requirement: null,
            },
          ],
          base_plan_id: null,
          version: 2,
          created_at: '2026-01-01T00:00:00Z',
          published_at: '2026-01-01T02:00:00Z',
        },
      });
      return;
    }
    await route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1 & 2. Decoupled availability retry + non-mentored lesson course filter
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.goto('/teacher');
  await expect(page.locator('.schedule-block', { hasText: 'Nguyễn Minh Hà' })).toBeVisible();
  await expect(page.locator('.schedule-block', { hasText: 'Hoàng Gia Hưng' })).toBeVisible();
  await expect(page.getByText(/Không thể tải khung giờ rảnh/)).toBeVisible();
  failAvailabilities = false;
  await page.getByRole('button', { name: 'Thử lại giờ rảnh', exact: true }).click();
  await expect(page.locator('.schedule-availability-band').first()).toBeVisible();

  await page.getByLabel('Lọc theo khóa học', { exact: true }).selectOption('Tiếng Anh Thương Mại');
  await expect(page.locator('.schedule-block', { hasText: 'Hoàng Gia Hưng' })).toBeVisible();
  await expect(page.locator('.schedule-block', { hasText: 'Nguyễn Minh Hà' })).toHaveCount(0);

  // 3. Slow AI job poll (>1500ms) is not aborted and renders completion
  await page.getByRole('link', { name: 'Trợ lý AI', exact: true }).click();
  const aiListRegion = page.getByRole('region', { name: 'Danh sách tác vụ AI', exact: true });
  await expect(aiListRegion.getByText('Đang xử lý', { exact: true })).toBeVisible();
  await expect(aiListRegion.getByText('Hoàn tất', { exact: true })).toBeVisible({ timeout: 10000 });
  expect(aiJobPollCount).toBe(2);

  // 4. Publishing assessment & learning plan via SPA navigation invalidates TeacherShell enrollments on /teacher/hoc-vien
  const primaryNav = page.getByRole('navigation', { name: 'Điều hướng chính', exact: true });
  await primaryNav.getByRole('link', { name: 'Học viên', exact: true }).click();
  const rosterRegion = page.getByRole('region', { name: 'Danh sách học viên', exact: true });
  await expect(rosterRegion.getByText('Chờ buổi đầu vào', { exact: true })).toBeVisible();
  const fetchesBeforeOnboarding = enrollmentsFetchCount;

  await rosterRegion.getByRole('link', { name: 'Đánh giá', exact: true }).click();
  await page.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  const assessModal = page.getByRole('dialog', { name: 'Công bố đánh giá', exact: true });
  await assessModal.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  await expect(
    page.getByText('Đã công bố đánh giá. Học viên có thể xem điểm và nhận xét từ bây giờ.', {
      exact: true,
    }),
  ).toBeVisible();

  await primaryNav.getByRole('link', { name: 'Học viên', exact: true }).click();
  await rosterRegion.getByRole('link', { name: 'Mở hồ sơ' }).click();
  await page.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  const planModal = page.getByRole('dialog', { name: 'Công bố lộ trình', exact: true });
  await planModal.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  await expect(
    page.getByText('Đã công bố lộ trình. Học viên có thể xem từ bây giờ.', { exact: true }),
  ).toBeVisible();

  await expect
    .poll(() => enrollmentsFetchCount)
    .toBeGreaterThanOrEqual(fetchesBeforeOnboarding + 2);
  await primaryNav.getByRole('link', { name: 'Học viên', exact: true }).click();
  await expect(rosterRegion.getByText('Sẵn sàng học', { exact: true })).toBeVisible();
  await expect(rosterRegion.getByText('Chờ buổi đầu vào', { exact: true })).toHaveCount(0);
});
