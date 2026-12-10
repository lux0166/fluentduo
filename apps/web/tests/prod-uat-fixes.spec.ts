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

  // Bug #7: Teacher live classroom 5-tab bar stays on a single row at 1280px
  await page.goto(`/teacher/lop-hoc/${lessonId}`);
  const sidebar = page.getByTestId('classroom-sidebar');
  await expect(sidebar).toBeVisible();
  const tabs = sidebar.locator('[role="tab"]');
  await expect(tabs).toHaveCount(5);
  const tabTops = await tabs.evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().top)),
  );
  expect(new Set(tabTops).size).toBe(1);

  // Bug #9: Teacher roster displays streak_days directly on cards (both 0 and >0)
  await page.goto('/teacher/hoc-vien');
  const streakBadges = page.getByTestId('roster-streak-badge');
  await expect(streakBadges).toHaveCount(2);
  await expect(page.locator('.teacher-roster-row').first()).toContainText('Chuỗi 0 ngày');
  await expect(page.locator('.teacher-roster-row').nth(1)).toContainText('Chuỗi 5 ngày');
});
