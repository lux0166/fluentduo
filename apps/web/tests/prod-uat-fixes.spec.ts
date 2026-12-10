import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import type { Enrollment, Lesson, User } from '../src/api';

const studentId = '00000000-0000-4000-8000-000000009101';
const teacherId = '00000000-0000-4000-8000-000000009102';
const enrollmentId = '00000000-0000-4000-8000-000000009103';
const lessonId = '00000000-0000-4000-8000-000000009104';

const studentUser: User = {
  id: studentId,
  display_name: 'Nguyễn Minh An',
  email: 'student@example.invalid',
  status: 'active',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  must_change_password: false,
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

const teacherUser: User = {
  id: teacherId,
  display_name: 'Cô Trần Ngọc Mai',
  email: 'teacher@example.invalid',
  status: 'active',
  roles: ['teacher'],
  permissions: [],
  admin_roles: [],
  must_change_password: false,
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

const enrollment: Enrollment = {
  id: enrollmentId,
  student_id: studentId,
  mentor_id: teacherId,
  course_id: '00000000-0000-4000-8000-000000009105',
  course_title_snapshot: 'IELTS Speaking 1-1',
  package_units_snapshot: 12,
  agreed_price_vnd: 4800000,
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'ready',
  status: 'active',
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
  student_display_name: studentUser.display_name,
};

function makeLiveLesson(): Lesson {
  const now = Date.now();
  return {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    availability_id: '00000000-0000-4000-8000-000000009106',
    starts_at: new Date(now - 10 * 60_000).toISOString(),
    ends_at: new Date(now + 50 * 60_000).toISOString(),
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: 'https://meet.google.com/abc-defg-hij',
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: '2026-10-01T00:00:00Z',
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    teacher_display_name: teacherUser.display_name,
    student_display_name: studentUser.display_name,
    course_title_snapshot: enrollment.course_title_snapshot,
    has_notes: false,
    has_feedback: false,
  };
}

test('Bug 3 & Bug 4: landing finale heading has no stray space before period, teacher name links to profile, and string/object certs render cleanly', async ({
  page,
}) => {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const teacher = {
      id: teacherId,
      display_name: 'Cô Trần Ngọc Mai',
      headline: 'Giảng viên IELTS 8.0',
      bio: 'Kinh nghiệm 6 năm giảng dạy 1-1.',
      specialties: 'IELTS Speaking',
      experience_years: 6,
      languages: ['vi', 'en'],
      certifications: ['TESOL', { title: 'CELTA', issuer: 'Cambridge', year: 2021 }, '   '],
      intro_video_url: null,
      avatar_url: null,
      timezone: 'Asia/Ho_Chi_Minh',
      avg_rating: 4.9,
      review_count: 12,
      created_at: '2026-10-01T00:00:00Z',
    };
    if (path === '/api/v1/public/teachers') {
      return route.fulfill({ json: { items: [teacher], next_cursor: null } });
    }
    if (path === `/api/v1/public/teachers/${teacherId}`) {
      return route.fulfill({ json: teacher });
    }
    if (path === `/api/v1/public/teachers/${teacherId}/availability-preview`) {
      return route.fulfill({ json: { teacher_id: teacherId, duration_minutes: 60, slots: [] } });
    }
    if (path === `/api/v1/public/teachers/${teacherId}/reviews`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, avg_rating: 4.9, review_count: 12 },
      });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const finaleHeading = page.locator('#finale-title');
  await expect(finaleHeading).toBeVisible();
  const finaleText = (await finaleHeading.innerText()).replace(/\s+/g, ' ').trim();
  expect(finaleText).toBe('Bắt đầu từ chính bạn.');
  expect(finaleText).not.toContain('bạn .');

  await page.goto('/giao-vien');
  const teacherHeadingLink = page.getByRole('heading', { level: 2 }).getByRole('link', {
    name: 'Cô Trần Ngọc Mai',
    exact: true,
  });
  await expect(teacherHeadingLink).toBeVisible();
  await teacherHeadingLink.click();
  await expect(page).toHaveURL(new RegExp(`/giao-vien/${teacherId}$`));

  const certSection = page.locator('section.legal-section', { hasText: 'Chứng chỉ chuyên môn' });
  await expect(certSection).toBeVisible();
  await expect(certSection).toContainText('TESOL');
  await expect(certSection).toContainText('CELTA — Cambridge (2021)');
  const emptyStrongs = await certSection
    .locator('strong')
    .evaluateAll((nodes) => nodes.filter((n) => (n.textContent ?? '').trim() === '').length);
  expect(emptyStrongs).toBe(0);
});

test('Bug 1, 2, 5, 10: scratchpad save persists version across saves, AI dock never overlaps main content, Google Meet does not truncate, rail tooltips dismiss on click, and logout completes cleanly', async ({
  page,
}) => {
  const liveLesson = makeLiveLesson();
  let scratchpadVersion = 0;
  let scratchpadNotes = '';
  let scratchpadVocab: Array<{ term: string; meaning?: string }> = [];
  let failNextScratchpadGet = false;
  const putVersionsSent: number[] = [];
  let logoutCalls = 0;
  let loggedOut = false;

  const failedRequests: Array<{ url: string; method: string; errorText: string }> = [];
  page.on('requestfailed', (req) => {
    failedRequests.push({
      url: req.url(),
      method: req.method(),
      errorText: req.failure()?.errorText ?? '',
    });
  });

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (path === '/realtime/stream') {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body: 'retry: 3000\n: connected\n\n',
      });
    }
    if (path === '/auth/me') {
      if (loggedOut) return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
      return route.fulfill({ json: studentUser });
    }
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-token-uat' } });
    if (path === '/auth/sessions/current' && req.method() === 'DELETE') {
      logoutCalls += 1;
      loggedOut = true;
      return route.fulfill({ status: 204, body: '' });
    }
    if (path === '/student/first-conversation') {
      return route.fulfill({ json: { available: false } });
    }
    if (path === '/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/enrollments/${enrollmentId}`) return route.fulfill({ json: enrollment });
    if (path === `/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 8, reserved: 1, consumed: 3 } },
      });
    }
    if (path === '/lessons') {
      return route.fulfill({ json: { items: [liveLesson], next_cursor: null } });
    }
    if (path === `/lessons/${lessonId}`) return route.fulfill({ json: liveLesson });
    if (path === `/lessons/${lessonId}/classroom/token`) {
      return route.fulfill({
        json: {
          mode: 'webrtc_p2p',
          provider: 'webrtc_p2p',
          session_id: '00000000-0000-4000-8000-000000009188',
          room_id: `lesson:${lessonId}`,
          participant_role: 'student',
          peer_connected: false,
          room_url: null,
          token: null,
          ice_servers: [],
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        },
      });
    }
    if (path === `/lessons/${lessonId}/classroom/presence`) {
      return route.fulfill({ json: { ok: true, peer_connected: false } });
    }
    if (path === `/lessons/${lessonId}/attendance-log`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          events: [],
          summary: {
            teacher: { total_present_seconds: 0 },
            student: { total_present_seconds: 0 },
          },
        },
      });
    }
    if (path === `/lessons/${lessonId}/classroom/scratchpad` && req.method() === 'GET') {
      if (failNextScratchpadGet) {
        failNextScratchpadGet = false;
        return route.fulfill({ status: 500, json: { code: 'SERVICE_UNAVAILABLE' } });
      }
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          shared_notes: scratchpadNotes,
          vocab_items: scratchpadVocab,
          version: scratchpadVersion,
          updated_by: null,
          updated_at: scratchpadVersion > 0 ? new Date().toISOString() : null,
        },
      });
    }
    if (path === `/lessons/${lessonId}/classroom/scratchpad` && req.method() === 'PUT') {
      const body = req.postDataJSON() as {
        shared_notes: string;
        vocab_items: Array<{ term: string; meaning?: string }>;
        version: number;
      };
      putVersionsSent.push(body.version);
      if (body.version !== scratchpadVersion) {
        return route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT' } });
      }
      scratchpadVersion += 1;
      scratchpadNotes = body.shared_notes;
      scratchpadVocab = body.vocab_items;
      return route.fulfill({
        status: 200,
        json: {
          lesson_id: lessonId,
          shared_notes: scratchpadNotes,
          vocab_items: scratchpadVocab,
          version: scratchpadVersion,
          updated_by: studentId,
          updated_at: new Date().toISOString(),
        },
      });
    }
    if (path === '/students/' + studentId) {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: studentUser.display_name,
          contact: '0901234567',
          target_description: 'Luyện IELTS Speaking',
          timezone: 'Asia/Ho_Chi_Minh',
          weekly_study_goal_days: 4,
          cefr_target: 'B2',
          target_deadline: null,
          preferred_skills: ['speaking'],
          version: 1,
        },
      });
    }
    if (path === '/privacy/export-requests' || path === '/privacy/deletion-requests') {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === '/teachers' || path === '/staff/teachers') {
      return route.fulfill({ json: { items: [teacherUser], next_cursor: null } });
    }
    if (path === '/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/chat/unread-count') {
      return route.fulfill({ json: { unread_chat_count: 0, unread_threads_count: 0 } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 720 });

  // 1. Classroom scratchpad save (Bug #1) + non-overlapping AI dock (Bug #2)
  await page.goto(`/student/lop-hoc/${lessonId}?ho-so=${enrollmentId}`);
  const scratchpadTab = page.getByRole('tab', { name: 'Bảng chung', exact: true });
  await expect(scratchpadTab).toBeVisible();
  await scratchpadTab.click();

  const scratchpad = page.getByTestId('classroom-scratchpad');
  await expect(scratchpad).toContainText('Phiên bản 0');
  await scratchpad.getByLabel('Ghi chú trực tiếp trong buổi học').fill('Note round 1');
  await scratchpad.getByLabel('Từ hoặc cụm từ mới').fill('break down');
  await scratchpad.getByLabel('Nghĩa tiếng Việt').fill('chia nhỏ vấn đề');
  await scratchpad.getByRole('button', { name: 'Thêm', exact: true }).click();

  // Verify AI dock does not overlap main content or Save button
  const mainBox = await page.locator('main#main').boundingBox();
  const fabBox = await page.getByTestId('learner-ai-fab').boundingBox();
  if (!mainBox || !fabBox) throw new Error('Expected main and learner-ai-fab bounding boxes');
  expect(fabBox.y).toBeGreaterThanOrEqual(mainBox.y + mainBox.height - 1);

  await scratchpad.getByRole('button', { name: 'Lưu bảng chung', exact: true }).click();
  await expect(scratchpad).toContainText('Đã lưu và đồng bộ bảng chung.');
  await expect(scratchpad).toContainText('Phiên bản 1');
  await expect(scratchpad.getByLabel('Ghi chú trực tiếp trong buổi học')).toHaveValue(
    'Note round 1',
  );
  await expect(scratchpad).toContainText('break down');

  // Second save sends version 1 and advances cleanly to Phiên bản 2 without 409
  await scratchpad.getByLabel('Ghi chú trực tiếp trong buổi học').fill('Note round 2');
  await scratchpad.getByRole('button', { name: 'Lưu bảng chung', exact: true }).click();
  await expect(scratchpad).toContainText('Phiên bản 2');
  expect(putVersionsSent).toEqual([0, 1]);

  // Failed "Tải lại" followed by local edit + 409 VERSION_CONFLICT must preserve local text
  // (never leak forceReload=true) and clicking "Tải bản mới" must clear the stale red 409 error
  failNextScratchpadGet = true;
  await scratchpad.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(scratchpad).toContainText('Phiên bản 2');
  await scratchpad.getByLabel('Ghi chú trực tiếp trong buổi học').fill('Unsaved local draft');
  scratchpadVersion = 3;
  scratchpadNotes = 'Teacher concurrent edit v3';
  await scratchpad.getByRole('button', { name: 'Lưu bảng chung', exact: true }).click();
  await expect(scratchpad.getByRole('button', { name: 'Tải bản mới', exact: true })).toBeVisible();
  await expect(scratchpad.getByLabel('Ghi chú trực tiếp trong buổi học')).toHaveValue(
    'Unsaved local draft',
  );
  await expect(
    scratchpad.getByText(
      'Bảng chung vừa được người kia cập nhật. Nhấn Tải bản mới để đồng bộ rồi lưu lại.',
    ),
  ).toBeVisible();

  await scratchpad.getByRole('button', { name: 'Tải bản mới', exact: true }).click();
  await expect(scratchpad.getByLabel('Ghi chú trực tiếp trong buổi học')).toHaveValue(
    'Teacher concurrent edit v3',
  );
  await expect(scratchpad).toContainText('Phiên bản 3');
  await expect(
    scratchpad.getByText(
      'Bảng chung vừa được người kia cập nhật. Nhấn Tải bản mới để đồng bộ rồi lưu lại.',
    ),
  ).toHaveCount(0);

  // Wide desktop viewport (1920x1080): AI popup aligns flush above learner-ai-fab
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.getByTestId('learner-ai-fab').click();
  await expect(page.getByTestId('learner-ai-popup')).toBeVisible();
  const wideFabBox = await page.getByTestId('learner-ai-fab').boundingBox();
  const widePopupBox = await page.getByTestId('learner-ai-popup').boundingBox();
  if (!wideFabBox || !widePopupBox) {
    throw new Error('Expected wide viewport fab and popup boxes');
  }
  expect(
    Math.abs(widePopupBox.x + widePopupBox.width - (wideFabBox.x + wideFabBox.width)),
  ).toBeLessThanOrEqual(2);
  await page.getByTestId('learner-ai-fab').click();
  await page.setViewportSize({ width: 1280, height: 720 });

  // 2. Schedule Google Meet non-truncation & rail tooltip dismissal (Bug #5)
  const scheduleRailLink = page
    .locator('.learner-fleet-rail nav.nav-dock')
    .getByRole('link', { name: 'Lịch học 1-1', exact: true });
  await scheduleRailLink.hover();
  await scheduleRailLink.click();
  await expect(page).toHaveURL(/\/student\/lich-hoc/);
  await expect(scheduleRailLink).toHaveAttribute('data-tip-dismissed', 'true');

  const timetable = page.getByRole('region', { name: 'Thời khóa biểu tuần', exact: true });
  await expect(timetable).toBeVisible();
  const meetLink = timetable.locator('a[href="https://meet.google.com/abc-defg-hij"]').first();
  await expect(meetLink).toBeVisible();
  await expect(meetLink).toContainText('Google Meet');
  const meetTruncated = await meetLink.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  expect(meetTruncated).toBe(false);

  // 3. Profile page non-overlap check (Bug #2)
  await page.goto('/student/ho-so');
  await expect(page.getByTestId('privacy-export-button')).toBeVisible();
  const profileMainBox = await page.locator('main#main').boundingBox();
  const profileFabBox = await page.getByTestId('learner-ai-fab').boundingBox();
  if (!profileMainBox || !profileFabBox) {
    throw new Error('Expected profile main and learner-ai-fab bounding boxes');
  }
  expect(profileFabBox.y).toBeGreaterThanOrEqual(profileMainBox.y + profileMainBox.height - 1);

  // 4. Logout cleanly completes DELETE /auth/sessions/current without aborting (Bug #10)
  await page.locator('.account-trigger').click();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap/);
  expect(logoutCalls).toBe(1);
  const abortedAuthCalls = failedRequests.filter(
    (item) => item.url.includes('/auth/sessions/current') || item.url.includes('/realtime/stream'),
  );
  expect(abortedAuthCalls).toEqual([]);
});

test('Bug 6, 7, 9: teacher schedule fits 1280px without overflow, shows Đang diễn ra in list, classroom 5-tab bar stays single-row, and roster shows streak_days even when 0', async ({
  page,
}) => {
  const liveLesson = makeLiveLesson();

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (path === '/realtime/stream') {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body: 'retry: 3000\n: connected\n\n',
      });
    }
    if (path === '/auth/me') return route.fulfill({ json: teacherUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-teacher' } });
    if (path === '/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: new Date().toISOString(),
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
              enrollment_id: enrollmentId,
              student_id: studentId,
              student_name: studentUser.display_name,
              mentor_id: teacherId,
              course_id: enrollment.course_id,
              course_title: enrollment.course_title_snapshot,
              package_units: 12,
              onboarding_policy: 'flexible',
              onboarding_status: 'ready',
              status: 'active',
              version: 1,
              available_lesson_units: 8,
              booked_lesson_units: 1,
              completed_lessons_count: 3,
              last_completed_lesson_at: null,
              next_scheduled_lesson_at: liveLesson.starts_at,
              days_since_last_lesson: null,
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              risk_flags: [],
              cefr_level: 'B1',
              placement_score: 70,
              streak_days: 0,
              total_study_hours: 3,
              last_activity_at: null,
              created_at: '2026-10-01T00:00:00Z',
            },
            {
              enrollment_id: '00000000-0000-4000-8000-000000009199',
              student_id: '00000000-0000-4000-8000-000000009198',
              student_name: 'Trần Quốc Bảo',
              mentor_id: teacherId,
              course_id: enrollment.course_id,
              course_title: enrollment.course_title_snapshot,
              package_units: 12,
              onboarding_policy: 'flexible',
              onboarding_status: 'ready',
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
              cefr_level: 'A2',
              placement_score: null,
              streak_days: 5,
              total_study_hours: 2,
              last_activity_at: null,
              created_at: '2026-10-01T00:00:00Z',
            },
          ],
        },
      });
    }
    if (path === '/lessons') {
      return route.fulfill({ json: { items: [liveLesson], next_cursor: null } });
    }
    if (path === `/lessons/${lessonId}`) return route.fulfill({ json: liveLesson });
    if (path === `/lessons/${lessonId}/classroom/token`) {
      return route.fulfill({
        json: {
          mode: 'webrtc_p2p',
          provider: 'webrtc_p2p',
          session_id: '00000000-0000-4000-8000-000000009189',
          room_id: `lesson:${lessonId}`,
          participant_role: 'teacher',
          peer_connected: false,
          room_url: null,
          token: null,
          ice_servers: [],
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        },
      });
    }
    if (path === `/lessons/${lessonId}/classroom/presence`) {
      return route.fulfill({ json: { ok: true, peer_connected: false } });
    }
    if (path === `/lessons/${lessonId}/attendance-log`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          events: [],
          summary: {
            teacher: { total_present_seconds: 0 },
            student: { total_present_seconds: 0 },
          },
        },
      });
    }
    if (path === '/teacher/teaching-summary') {
      return route.fulfill({
        json: { month: '2026-12', completed_lessons: 3, taught_hours: 3 },
      });
    }
    if (path === '/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/chat/unread-count') {
      return route.fulfill({ json: { unread_chat_count: 0, unread_threads_count: 0 } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1280, height: 720 });

  // Bug #6: Teacher schedule at 1280px keeps page overflow-free, trims excess timeline width, and list badge says "Đang diễn ra"
  await page.goto('/teacher');
  const scheduleGrid = page.locator('.schedule-grid-scroll');
  await expect(scheduleGrid).toBeVisible();
  const pageOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(pageOverflow).toBeLessThanOrEqual(0);
  const timelineWidth = await page
    .locator('.schedule-timeline')
    .evaluate((el) => Math.round(el.getBoundingClientRect().width));
  expect(timelineWidth).toBeLessThanOrEqual(1520);

  const agendaPanel = page.locator('.schedule-agenda-panel');
  await expect(agendaPanel).toContainText('Đang diễn ra');

  // Bug #7: Teacher live classroom 5-tab bar stays on a single row at 1280px with zero horizontal clipping
  await page.goto(`/teacher/lop-hoc/${lessonId}`);
  const sidebar = page.getByTestId('classroom-sidebar');
  await expect(sidebar).toBeVisible();
  const tabsList = sidebar.locator('[role="tablist"]');
  const tabs = sidebar.locator('[role="tab"]');
  await expect(tabs).toHaveCount(5);
  const tabMetrics = await tabsList.evaluate((list) => {
    const listRect = list.getBoundingClientRect();
    const nodes = [...list.querySelectorAll('[role="tab"]')];
    return {
      listOverflow: list.scrollWidth - list.clientWidth,
      tops: nodes.map((node) => Math.round(node.getBoundingClientRect().top)),
      anyClippedRight: nodes.some(
        (node) => node.getBoundingClientRect().right > listRect.right + 1,
      ),
    };
  });
  expect(tabMetrics.listOverflow).toBeLessThanOrEqual(0);
  expect(new Set(tabMetrics.tops).size).toBe(1);
  expect(tabMetrics.anyClippedRight).toBe(false);

  // Bug #9: Teacher roster displays streak_days directly on cards (both 0 and >0)
  await page.goto('/teacher/hoc-vien');
  const streakBadges = page.getByTestId('roster-streak-badge');
  await expect(streakBadges).toHaveCount(2);
  await expect(page.locator('.teacher-roster-row').first()).toContainText('Chuỗi 0 ngày');
  await expect(page.locator('.teacher-roster-row').nth(1)).toContainText('Chuỗi 5 ngày');
});

test('Bug 10 real streaming SSE: logout finishes live open SSE stream with zero net::ERR_ABORTED under split write/end and WAN latency, then reconnects on re-login', async ({
  page,
  context,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Expected Playwright baseURL');
  const upstream = new URL(baseURL);

  let loggedOut = false;
  let sseOpenCount = 0;
  let splitEndDelayMs = 25;
  let flushDelayMs = 220;
  const openStreams = new Set<http.ServerResponse>();

  const proxyServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const p = reqUrl.pathname;

    if (p.startsWith('/api/v1/')) {
      const apiPath = p.slice('/api/v1'.length);
      if (apiPath === '/realtime/stream') {
        sseOpenCount += 1;
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write('retry: 3000\n: connected\n\n');
        openStreams.add(res);
        req.on('close', () => openStreams.delete(res));
        return;
      }

      const sendJson = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };

      if (apiPath === '/auth/me') {
        if (loggedOut) return sendJson(401, { code: 'UNAUTHENTICATED' });
        return sendJson(200, studentUser);
      }
      if (apiPath === '/auth/csrf') return sendJson(200, { csrf_token: 'csrf-real-sse' });
      if (apiPath === '/auth/sessions/current' && req.method === 'DELETE') {
        loggedOut = true;
        const active = [...openStreams];
        setTimeout(() => {
          for (const stream of active) {
            if (!stream.writableEnded) {
              stream.write('event: session.ended\ndata: {}\n\n');
              setTimeout(() => {
                if (!stream.writableEnded) stream.end();
              }, splitEndDelayMs);
            }
          }
        }, flushDelayMs);
        res.writeHead(204);
        res.end();
        return;
      }
      if (apiPath === '/auth/sessions' && req.method === 'POST') {
        loggedOut = false;
        return sendJson(201, { user: studentUser, csrf_token: 'csrf-real-sse-2' });
      }
      if (apiPath === '/student/first-conversation') return sendJson(200, { available: false });
      if (apiPath === '/enrollments')
        return sendJson(200, { items: [enrollment], next_cursor: null });
      if (apiPath === `/enrollments/${enrollmentId}`) return sendJson(200, enrollment);
      if (apiPath === `/enrollments/${enrollmentId}/credit-ledger`) {
        return sendJson(200, {
          items: [],
          next_cursor: null,
          totals: { available: 8, reserved: 1, consumed: 3 },
        });
      }
      if (apiPath === '/lessons')
        return sendJson(200, { items: [makeLiveLesson()], next_cursor: null });
      if (apiPath === '/notifications') {
        return sendJson(200, { items: [], next_cursor: null, unread_count: 0 });
      }
      if (apiPath === '/chat/unread-count') {
        return sendJson(200, { unread_chat_count: 0, unread_threads_count: 0 });
      }
      return sendJson(200, { items: [], next_cursor: null });
    }

    const proxyReq = http.request(
      {
        hostname: upstream.hostname,
        port: upstream.port,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: upstream.host },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 200, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(proxyReq);
  });

  await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
  const proxyOrigin = `http://127.0.0.1:${(proxyServer.address() as AddressInfo).port}`;

  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  const seenRequests = new Map<string, { url: string; method: string }>();
  const cdpFailures: Array<{ url: string; method: string; errorText: string }> = [];
  cdp.on('Network.requestWillBeSent', (event) => {
    seenRequests.set(event.requestId, { url: event.request.url, method: event.request.method });
  });
  cdp.on('Network.loadingFailed', (event) => {
    const reqInfo = seenRequests.get(event.requestId);
    if (
      reqInfo &&
      (reqInfo.url.includes('/realtime/stream') || reqInfo.url.includes('/auth/sessions/current'))
    ) {
      cdpFailures.push({ ...reqInfo, errorText: event.errorText });
    }
  });

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${proxyOrigin}/student`);
    await expect(page.locator('.account-trigger')).toBeVisible();
    await expect.poll(() => openStreams.size).toBe(1);

    // Click logout while SSE stream is genuinely open; server delays 220ms + splits write/end by 25ms
    await page.locator('.account-trigger').click();
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await expect(page).toHaveURL(/\/dang-nhap/);
    await expect.poll(() => openStreams.size).toBe(0);
    expect(cdpFailures).toEqual([]);

    // Log back in without reloading page -> SSE stream must resume cleanly
    splitEndDelayMs = 0;
    flushDelayMs = 0;
    await page.getByLabel('Email', { exact: true }).fill('student@example.invalid');
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Password123!');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/student/);
    await expect.poll(() => sseOpenCount).toBeGreaterThanOrEqual(2);
    await expect.poll(() => openStreams.size).toBe(1);
    expect(cdpFailures).toEqual([]);
  } finally {
    for (const stream of [...openStreams]) {
      if (!stream.writableEnded) stream.end();
    }
    await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
  }
});

test('Bug 10 classroom direct logout (Student & Teacher): cleanly leaves room before DELETE /auth/sessions/current, finishes 204/SSE with zero net::ERR_ABORTED, fires zero post-logout 401s or spurious expired alert, and restores real expiry detection after re-login', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Expected Playwright baseURL');
  const upstream = new URL(baseURL);
  const liveLesson = makeLiveLesson();

  let activeRole: 'student' | 'teacher' = 'student';
  let loggedOut = false;
  let forceNextProtected401 = false;
  const openStreams = new Set<http.ServerResponse>();
  const eventLog: Array<{ kind: string; detail: string }> = [];
  const postLogoutRequests: Array<{ method: string; path: string }> = [];

  const proxyServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const p = reqUrl.pathname;

    if (p.startsWith('/api/v1/')) {
      const apiPath = p.slice('/api/v1'.length);
      const sendJson = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };

      if (apiPath === '/realtime/stream') {
        if (loggedOut) return sendJson(401, { code: 'UNAUTHENTICATED' });
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write('retry: 3000\n: connected\n\n');
        openStreams.add(res);
        req.on('close', () => openStreams.delete(res));
        return;
      }
      if (apiPath === '/auth/csrf') {
        return sendJson(200, { csrf_token: loggedOut ? 'prelogin-csrf' : 'session-csrf' });
      }
      if (apiPath === '/auth/sessions/current' && req.method === 'DELETE') {
        eventLog.push({ kind: 'logout', detail: activeRole });
        loggedOut = true;
        const active = [...openStreams];
        setTimeout(() => {
          for (const stream of active) {
            if (!stream.writableEnded) {
              stream.end('event: session.ended\ndata: {}\n\n');
            }
          }
        }, 70);
        setTimeout(() => {
          res.writeHead(204);
          res.end();
        }, 50);
        return;
      }
      if (apiPath === '/auth/sessions' && req.method === 'POST') {
        loggedOut = false;
        const user = activeRole === 'student' ? studentUser : teacherUser;
        return sendJson(201, { user, csrf_token: 'session-csrf-relogin' });
      }
      if (loggedOut) {
        postLogoutRequests.push({
          method: req.method ?? 'GET',
          path: reqUrl.pathname + reqUrl.search,
        });
        return sendJson(401, { code: 'UNAUTHENTICATED' });
      }
      if (apiPath === '/auth/me') {
        return sendJson(200, activeRole === 'student' ? studentUser : teacherUser);
      }
      if (forceNextProtected401 && (apiPath === '/lessons' || apiPath === `/lessons/${lessonId}`)) {
        forceNextProtected401 = false;
        loggedOut = true;
        return sendJson(401, { code: 'UNAUTHENTICATED' });
      }
      if (apiPath === '/student/first-conversation') return sendJson(200, { available: false });
      if (apiPath === '/enrollments') {
        return sendJson(200, { items: [enrollment], next_cursor: null });
      }
      if (apiPath === `/enrollments/${enrollmentId}`) return sendJson(200, enrollment);
      if (apiPath === `/enrollments/${enrollmentId}/credit-ledger`) {
        return sendJson(200, {
          items: [],
          next_cursor: null,
          totals: { available: 8, reserved: 1, consumed: 3 },
        });
      }
      if (apiPath === '/lessons') return sendJson(200, { items: [liveLesson], next_cursor: null });
      if (apiPath === `/lessons/${lessonId}`) return sendJson(200, liveLesson);
      if (apiPath === `/lessons/${lessonId}/classroom/token`) {
        return sendJson(200, {
          mode: 'webrtc_p2p',
          provider: 'webrtc_p2p',
          session_id: `00000000-0000-4000-8000-00000000918${activeRole === 'student' ? '1' : '2'}`,
          room_id: `lesson:${lessonId}`,
          participant_role: activeRole,
          peer_connected: false,
          room_url: null,
          token: null,
          ice_servers: [],
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        });
      }
      if (apiPath === `/lessons/${lessonId}/classroom/presence`) {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
            action?: string;
          };
          eventLog.push({ kind: 'presence', detail: parsed.action ?? 'unknown' });
          sendJson(200, { ok: true, peer_connected: false });
        });
        return;
      }
      if (apiPath === `/lessons/${lessonId}/attendance-log`) {
        return sendJson(200, {
          lesson_id: lessonId,
          events: [],
          summary: {
            teacher: { total_present_seconds: 0 },
            student: { total_present_seconds: 0 },
          },
        });
      }
      if (apiPath === '/teacher/roster') {
        return sendJson(200, {
          as_of: new Date().toISOString(),
          counts: { total: 1 },
          items: [],
        });
      }
      if (apiPath === '/notifications') {
        return sendJson(200, { items: [], next_cursor: null, unread_count: 0 });
      }
      if (apiPath === '/chat/unread-count') {
        return sendJson(200, { unread_chat_count: 0, unread_threads_count: 0 });
      }
      return sendJson(200, { items: [], next_cursor: null });
    }

    const proxyReq = http.request(
      {
        hostname: upstream.hostname,
        port: upstream.port,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: upstream.host },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 200, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(proxyReq);
  });

  await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
  const proxyOrigin = `http://127.0.0.1:${(proxyServer.address() as AddressInfo).port}`;

  try {
    for (const role of ['student', 'teacher'] as const) {
      activeRole = role;
      loggedOut = false;
      forceNextProtected401 = false;
      eventLog.length = 0;
      postLogoutRequests.length = 0;

      const context = await browser.newContext();
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');

      const seenRequests = new Map<string, { url: string; method: string }>();
      const cdpFailures: Array<{ url: string; method: string; errorText: string }> = [];
      const http4xxResponses: Array<{ url: string; method: string; status: number }> = [];
      const finishedUrls: string[] = [];

      cdp.on('Network.requestWillBeSent', (event) => {
        seenRequests.set(event.requestId, { url: event.request.url, method: event.request.method });
      });
      cdp.on('Network.responseReceived', (event) => {
        const reqInfo = seenRequests.get(event.requestId);
        if (reqInfo && event.response.status >= 400) {
          http4xxResponses.push({ ...reqInfo, status: event.response.status });
        }
      });
      cdp.on('Network.loadingFinished', (event) => {
        const reqInfo = seenRequests.get(event.requestId);
        if (reqInfo) finishedUrls.push(`${reqInfo.method} ${reqInfo.url}`);
      });
      cdp.on('Network.loadingFailed', (event) => {
        const reqInfo = seenRequests.get(event.requestId);
        if (reqInfo) {
          cdpFailures.push({ ...reqInfo, errorText: event.errorText });
        }
      });

      try {
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.goto(`${proxyOrigin}/${role}/lop-hoc/${lessonId}`);
        await expect(page.getByTestId('classroom-sidebar')).toBeVisible();
        await expect.poll(() => openStreams.size).toBe(1);
        await expect
          .poll(() =>
            eventLog.some((entry) => entry.kind === 'presence' && entry.detail === 'join'),
          )
          .toBe(true);

        // Expire the 30s student enrollment gate cache TTL before clicking logout so any
        // mid-logout re-render would previously trigger GET /enrollments?role=student&limit=1 -> 401
        await page.evaluate(() => {
          const realNow = Date.now.bind(Date);
          Date.now = () => realNow() + 35_000;
        });

        if (role === 'student') {
          await page.locator('.account-trigger').click();
        } else {
          await page.locator('details.account summary').click();
        }
        await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
        await expect(page).toHaveURL(/\/dang-nhap/);
        await expect.poll(() => openStreams.size).toBe(0);
        await page.waitForTimeout(300);

        // Verify classroom leave completed BEFORE DELETE /auth/sessions/current
        const leaveIndex = eventLog.findIndex(
          (entry) => entry.kind === 'presence' && entry.detail === 'leave',
        );
        const logoutIndex = eventLog.findIndex((entry) => entry.kind === 'logout');
        expect(leaveIndex).toBeGreaterThanOrEqual(0);
        expect(logoutIndex).toBeGreaterThan(leaveIndex);

        // Zero post-logout requests, zero 401s, zero net::ERR_ABORTED, zero spurious expired alert
        expect(postLogoutRequests).toEqual([]);
        expect(http4xxResponses).toEqual([]);
        expect(cdpFailures).toEqual([]);
        expect(
          finishedUrls.some(
            (entry) => entry.includes('DELETE ') && entry.includes('/auth/sessions/current'),
          ),
        ).toBe(true);
        expect(
          finishedUrls.some(
            (entry) => entry.includes('GET ') && entry.includes('/realtime/stream'),
          ),
        ).toBe(true);
        await expect(page.getByText(/Phiên đăng nhập đã hết hạn/)).toHaveCount(0);

        // Re-login as Student without reload and verify genuine 401 expiry STILL shows expired alert
        if (role === 'student') {
          await page.getByLabel('Email', { exact: true }).fill('student@example.invalid');
          await page.getByLabel('Mật khẩu', { exact: true }).fill('Password123!');
          await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
          await expect(page).toHaveURL(/\/student/);
          await expect.poll(() => openStreams.size).toBe(1);

          // Pure client-side SPA navigation (no page reload) to prove endSessionLogout() restored expiry handling
          forceNextProtected401 = true;
          await page
            .locator('.learner-fleet-rail nav.nav-dock')
            .getByRole('link', { name: 'Lịch học 1-1', exact: true })
            .click();
          await expect(page).toHaveURL(/\/dang-nhap/);
          await expect(
            page.getByText('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục.', {
              exact: true,
            }),
          ).toBeVisible();
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    for (const stream of [...openStreams]) {
      if (!stream.writableEnded) stream.end();
    }
    await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
  }
});

test('Bug 10 adversarial classroom logout: drains in-flight chat/attendance requests, prevents cascade 401s, handles 503 logout rollback + retry, keeps SPA public /khoa-hoc working after logout, and handles genuine remote expiry inside classroom without doomed 401 leave', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Expected Playwright baseURL');
  const upstream = new URL(baseURL);
  const liveLesson = makeLiveLesson();
  const threadId = '00000000-0000-4000-8000-000000009777';

  let loggedOut = false;
  let failNextDeleteWith503 = false;
  let forceNextScratchpad401 = false;
  let delayThreadsMs = 0;
  let delayAttendanceMs = 0;
  const openStreams = new Set<http.ServerResponse>();
  const postLogoutRequests: Array<{ method: string; path: string; body?: string }> = [];
  const presenceActions: string[] = [];
  let publicCoursesCalls = 0;

  const proxyServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const p = reqUrl.pathname;

    if (p.startsWith('/api/v1/')) {
      const apiPath = p.slice('/api/v1'.length);
      const sendJson = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };

      if (apiPath === '/public/courses') {
        publicCoursesCalls += 1;
        return sendJson(200, {
          items: [
            {
              id: '00000000-0000-4000-8000-000000009500',
              code: 'COMM-1V1-12',
              title: 'Giao tiếp 1-1 thực chiến',
              description: 'Khóa luyện giao tiếp 1 kèm 1',
              cover_image_url: null,
              cefr_from: 'A2',
              cefr_to: 'B2',
              package_units: 12,
              price_vnd: 3600000,
              lesson_duration_minutes: 60,
              credit_validity_days: 90,
              is_trial_eligible: true,
              onboarding_policy: 'flexible',
              syllabus_json: [],
            },
          ],
          next_cursor: null,
        });
      }
      if (apiPath === '/realtime/stream') {
        if (loggedOut) return sendJson(401, { code: 'UNAUTHENTICATED' });
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write('retry: 3000\n: connected\n\n');
        openStreams.add(res);
        req.on('close', () => openStreams.delete(res));
        return;
      }
      if (apiPath === '/auth/csrf') {
        return sendJson(200, { csrf_token: loggedOut ? 'prelogin-csrf' : 'session-csrf' });
      }
      if (apiPath === '/auth/sessions/current' && req.method === 'DELETE') {
        if (failNextDeleteWith503) {
          failNextDeleteWith503 = false;
          return sendJson(503, { code: 'SERVICE_UNAVAILABLE' });
        }
        loggedOut = true;
        const active = [...openStreams];
        setTimeout(() => {
          for (const stream of active) {
            if (!stream.writableEnded) stream.end('event: session.ended\ndata: {}\n\n');
          }
        }, 40);
        setTimeout(() => {
          res.writeHead(204);
          res.end();
        }, 30);
        return;
      }
      if (apiPath === '/auth/sessions' && req.method === 'POST') {
        loggedOut = false;
        return sendJson(201, { user: studentUser, csrf_token: 'session-csrf-2' });
      }
      if (loggedOut) {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          postLogoutRequests.push({
            method: req.method ?? 'GET',
            path: reqUrl.pathname + reqUrl.search,
            ...(chunks.length > 0 ? { body: Buffer.concat(chunks).toString('utf8') } : {}),
          });
          sendJson(401, { code: 'UNAUTHENTICATED' });
        });
        return;
      }
      if (apiPath === '/auth/me') return sendJson(200, studentUser);
      if (apiPath === '/student/first-conversation') return sendJson(200, { available: false });
      if (apiPath === '/enrollments')
        return sendJson(200, { items: [enrollment], next_cursor: null });
      if (apiPath === `/enrollments/${enrollmentId}`) return sendJson(200, enrollment);
      if (apiPath === `/lessons/${lessonId}`) return sendJson(200, liveLesson);
      if (apiPath === `/lessons/${lessonId}/classroom/token`) {
        return sendJson(200, {
          mode: 'webrtc_p2p',
          provider: 'webrtc_p2p',
          session_id: '00000000-0000-4000-8000-000000009188',
          room_id: `lesson:${lessonId}`,
          participant_role: 'student',
          peer_connected: false,
          room_url: null,
          token: null,
          ice_servers: [],
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        });
      }
      if (apiPath === `/lessons/${lessonId}/classroom/presence`) {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
            action?: string;
          };
          presenceActions.push(parsed.action ?? 'unknown');
          sendJson(200, { ok: true, peer_connected: false });
        });
        return;
      }
      if (apiPath === `/lessons/${lessonId}/classroom/scratchpad`) {
        if (forceNextScratchpad401) {
          forceNextScratchpad401 = false;
          loggedOut = true;
          return sendJson(401, { code: 'UNAUTHENTICATED' });
        }
        return sendJson(200, {
          lesson_id: lessonId,
          shared_notes: '',
          vocab_items: [],
          version: 0,
          updated_by: null,
          updated_at: null,
        });
      }
      if (apiPath === `/lessons/${lessonId}/attendance-log`) {
        const reply = () =>
          sendJson(200, {
            lesson_id: lessonId,
            events: [],
            summary: {
              teacher: { total_present_seconds: 0 },
              student: { total_present_seconds: 0 },
            },
          });
        if (delayAttendanceMs > 0) {
          const d = delayAttendanceMs;
          delayAttendanceMs = 0;
          setTimeout(reply, d);
        } else {
          reply();
        }
        return;
      }
      if (apiPath === '/chat/threads') {
        const reply = () =>
          sendJson(200, {
            items: [
              {
                id: threadId,
                enrollment_id: enrollmentId,
                student_id: studentId,
                teacher_id: teacherId,
                student_name: studentUser.display_name,
                teacher_name: teacherUser.display_name,
                course_title: enrollment.course_title_snapshot,
                unread_count: 1,
                last_message_at: new Date().toISOString(),
                created_at: '2026-10-01T00:00:00Z',
              },
            ],
            next_cursor: null,
          });
        if (delayThreadsMs > 0) {
          const d = delayThreadsMs;
          delayThreadsMs = 0;
          setTimeout(reply, d);
        } else {
          reply();
        }
        return;
      }
      if (apiPath === `/chat/threads/${threadId}/messages`) {
        return sendJson(200, { items: [], next_cursor: null });
      }
      if (apiPath === `/chat/threads/${threadId}/reads`) {
        return sendJson(200, { ok: true });
      }
      if (apiPath === '/notifications') {
        return sendJson(200, { items: [], next_cursor: null, unread_count: 0 });
      }
      if (apiPath === '/chat/unread-count') {
        return sendJson(200, { unread_chat_count: 0, unread_threads_count: 0 });
      }
      return sendJson(200, { items: [], next_cursor: null });
    }

    const proxyReq = http.request(
      {
        hostname: upstream.hostname,
        port: upstream.port,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: upstream.host },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 200, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(proxyReq);
  });

  await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
  const proxyOrigin = `http://127.0.0.1:${(proxyServer.address() as AddressInfo).port}`;

  try {
    // Part A: In-flight QuickLessonChat threads + slow attendance drained cleanly, zero cascade 401s,
    // and pure SPA navigation to public /khoa-hoc works without page reload after logout
    {
      const context = await browser.newContext();
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');

      const seenRequests = new Map<string, { url: string; method: string }>();
      const cdpFailures: Array<{ url: string; method: string; errorText: string }> = [];
      const http4xxResponses: Array<{ url: string; method: string; status: number }> = [];
      cdp.on('Network.requestWillBeSent', (event) => {
        seenRequests.set(event.requestId, { url: event.request.url, method: event.request.method });
      });
      cdp.on('Network.responseReceived', (event) => {
        const reqInfo = seenRequests.get(event.requestId);
        if (reqInfo && event.response.status >= 400) {
          http4xxResponses.push({ ...reqInfo, status: event.response.status });
        }
      });
      cdp.on('Network.loadingFailed', (event) => {
        const reqInfo = seenRequests.get(event.requestId);
        if (reqInfo) cdpFailures.push({ ...reqInfo, errorText: event.errorText });
      });

      try {
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.goto(`${proxyOrigin}/student/lop-hoc/${lessonId}`);
        await expect(page.getByTestId('classroom-sidebar')).toBeVisible();
        await expect.poll(() => openStreams.size).toBe(1);
        await expect.poll(() => presenceActions.includes('join')).toBe(true);

        // Open Chat tab with slow GET /chat/threads (140ms) and immediately click Đăng xuất
        // while /chat/threads is in flight; /chat/threads must drain as 200 and MUST NOT
        // cascade into GET /chat/threads/:id/messages or POST .../reads -> 401
        delayThreadsMs = 140;
        await page.getByRole('tab', { name: 'Chat', exact: true }).click();
        await page.locator('.account-trigger').click();
        await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();

        await expect(page).toHaveURL(/\/dang-nhap/);
        await expect.poll(() => openStreams.size).toBe(0);
        await page.waitForTimeout(250);

        expect(postLogoutRequests).toEqual([]);
        expect(http4xxResponses).toEqual([]);
        expect(cdpFailures).toEqual([]);
        await expect(page.getByText(/Phiên đăng nhập đã hết hạn/)).toHaveCount(0);

        // Pure client-side SPA navigation from /dang-nhap -> / -> /khoa-hoc (no page reload)
        // proves finishSessionLogoutTransition() allows public useLoad hooks to run cleanly
        await page.locator('a.brand-link').click();
        await expect(page).toHaveURL(
          new RegExp(`^${proxyOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/$`),
        );
        await page
          .locator('nav.desktop-nav')
          .getByRole('link', { name: 'Khóa học', exact: true })
          .click();
        await expect(page).toHaveURL(/\/khoa-hoc/);
        await expect(page.getByText('Giao tiếp 1-1 thực chiến')).toBeVisible();
        expect(publicCoursesCalls).toBeGreaterThanOrEqual(1);
      } finally {
        await context.close();
      }
    }

    // Part B: Failed 503 logout rollback + retry, then re-login & genuine remote 401 expiry inside classroom
    {
      loggedOut = false;
      presenceActions.length = 0;
      postLogoutRequests.length = 0;

      const context = await browser.newContext();
      const page = await context.newPage();
      try {
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.goto(`${proxyOrigin}/student/lop-hoc/${lessonId}`);
        await expect(page.getByTestId('classroom-sidebar')).toBeVisible();
        await expect.poll(() => openStreams.size).toBe(1);
        await expect.poll(() => presenceActions.includes('join')).toBe(true);

        // First logout attempt fails with 503 -> stays in classroom, rolls back, SSE resumes
        failNextDeleteWith503 = true;
        await page.locator('.account-trigger').click();
        await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/student/lop-hoc/${lessonId}`));
        await expect(page.getByRole('alert')).toBeVisible();

        // Second logout attempt succeeds cleanly with zero post-logout 401s
        await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
        await expect(page).toHaveURL(/\/dang-nhap/);
        await expect.poll(() => openStreams.size).toBe(0);
        await page.waitForTimeout(200);
        expect(postLogoutRequests).toEqual([]);
        await expect(page.getByText(/Phiên đăng nhập đã hết hạn/)).toHaveCount(0);

        // Re-login into Live Classroom, then simulate genuine remote revocation on attendance refresh
        await page.getByLabel('Email', { exact: true }).fill('student@example.invalid');
        await page.getByLabel('Mật khẩu', { exact: true }).fill('Password123!');
        await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
        await expect(page).toHaveURL(/\/student/);

        presenceActions.length = 0;
        postLogoutRequests.length = 0;
        await page.goto(`${proxyOrigin}/student/lop-hoc/${lessonId}`);
        await expect(page.getByTestId('classroom-sidebar')).toBeVisible();
        await expect.poll(() => presenceActions.includes('join')).toBe(true);

        // Trigger genuine 401 inside Live Classroom via opening Bảng chung (GET /classroom/scratchpad)
        forceNextScratchpad401 = true;
        await page.getByRole('tab', { name: 'Bảng chung', exact: true }).click();
        await expect(page).toHaveURL(/\/dang-nhap/);
        await expect(
          page.getByText('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục.', {
            exact: true,
          }),
        ).toBeVisible();
        await page.waitForTimeout(200);

        // Unmounting Live Classroom after genuine expiry MUST NOT send a doomed 401 leave!
        expect(postLogoutRequests).toEqual([]);
      } finally {
        await context.close();
      }
    }
  } finally {
    for (const stream of [...openStreams]) {
      if (!stream.writableEnded) stream.end();
    }
    await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
  }
});
