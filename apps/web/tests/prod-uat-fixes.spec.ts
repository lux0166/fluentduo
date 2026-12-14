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
    if (path === '/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: new Date().toISOString(),
          counts: {
            total: 1,
            active: 1,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            pending_grading: 0,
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
              package_units: enrollment.package_units_snapshot,
              onboarding_policy: enrollment.onboarding_policy_snapshot,
              onboarding_status: enrollment.onboarding_status,
              status: enrollment.status,
              version: enrollment.version,
              available_lesson_units: 5,
              booked_lesson_units: 1,
              completed_lessons_count: 2,
              last_completed_lesson_at: null,
              next_scheduled_lesson_at: null,
              days_since_last_lesson: null,
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              risk_flags: [],
              created_at: enrollment.created_at,
            },
          ],
        },
      });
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

  // 1. Classroom scratchpad save (Bug #1) inside standalone Google Meet live stage (no LearnerShell AI dock)
  await page.goto(`/student/lop-hoc/${lessonId}?ho-so=${enrollmentId}`);
  await expect(page.getByTestId('classroom-lobby')).toBeVisible();
  await page.getByTestId('classroom-join-btn').click();
  await expect(page.getByTestId('classroom-live-stage')).toBeVisible();
  await page.getByTestId('dock-scratchpad-btn').click();

  const scratchpad = page.getByTestId('classroom-scratchpad');
  await expect(scratchpad).toContainText('Phiên bản 0');
  await scratchpad.getByLabel('Ghi chú trực tiếp trong buổi học').fill('Note round 1');
  await scratchpad.getByLabel('Từ hoặc cụm từ mới').fill('break down');
  await scratchpad.getByLabel('Nghĩa tiếng Việt').fill('chia nhỏ vấn đề');
  await scratchpad.getByRole('button', { name: 'Thêm', exact: true }).click();

  // Standalone classroom renders outside LearnerShell with zero dashboard AI dock
  await expect(page.getByTestId('learner-ai-dock')).toHaveCount(0);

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

  // 2. Schedule Google Meet non-truncation & rail tooltip dismissal (Bug #5)
  await page.goto(`/student?ho-so=${enrollmentId}`);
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

  // 3. Profile page non-overlap check (Bug #2) + wide desktop AI popup alignment
  await page.goto('/student/ho-so');
  await expect(page.getByTestId('privacy-export-button')).toBeVisible();
  const profileMainBox = await page.locator('main#main').boundingBox();
  const profileFabBox = await page.getByTestId('learner-ai-fab').boundingBox();
  if (!profileMainBox || !profileFabBox) {
    throw new Error('Expected profile main and learner-ai-fab bounding boxes');
  }
  expect(profileFabBox.y).toBeGreaterThanOrEqual(profileMainBox.y + profileMainBox.height - 1);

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

  // Bug #7: Teacher live classroom tools 3-tab bar stays on a single row at 1280px with zero horizontal clipping
  await page.goto(`/teacher/lop-hoc/${lessonId}`);
  await expect(page.getByTestId('classroom-lobby')).toBeVisible();
  await page.getByTestId('classroom-join-btn').click();
  await expect(page.getByTestId('classroom-live-stage')).toBeVisible();
  await page.getByTestId('dock-tools-btn').click();
  const sidebar = page.getByTestId('classroom-sidebar');
  await expect(sidebar).toBeVisible();
  const tabsList = sidebar.locator('[role="tablist"]');
  const tabs = sidebar.locator('[role="tab"]');
  await expect(tabs).toHaveCount(3);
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
    proxyServer.closeAllConnections?.();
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
        await expect(page.getByTestId('classroom-lobby')).toBeVisible();
        await page.getByTestId('classroom-join-btn').click();
        await expect(page.getByTestId('classroom-live-stage')).toBeVisible();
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

        await page.getByTestId('classroom-account-menu-btn').click();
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
    proxyServer.closeAllConnections?.();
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
        await expect(page.getByTestId('classroom-lobby')).toBeVisible();
        await page.getByTestId('classroom-join-btn').click();
        await expect(page.getByTestId('classroom-live-stage')).toBeVisible();
        await expect.poll(() => openStreams.size).toBe(1);
        await expect.poll(() => presenceActions.includes('join')).toBe(true);

        // Open Chat drawer with slow GET /chat/threads (140ms) and immediately click Đăng xuất
        // while /chat/threads is in flight; /chat/threads must drain as 200 and MUST NOT
        // cascade into GET /chat/threads/:id/messages or POST .../reads -> 401
        delayThreadsMs = 140;
        await page.getByTestId('dock-chat-btn').click();
        await page.getByTestId('classroom-account-menu-btn').click();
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
        await expect(
          page.locator('#public-courses-main').getByText('Giao tiếp 1-1 thực chiến'),
        ).toBeVisible();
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
        await expect(page.getByTestId('classroom-lobby')).toBeVisible();
        await page.getByTestId('classroom-join-btn').click();
        await expect(page.getByTestId('classroom-live-stage')).toBeVisible();
        await expect.poll(() => openStreams.size).toBe(1);
        await expect.poll(() => presenceActions.includes('join')).toBe(true);

        // First logout attempt fails with 503 -> stays in classroom, rolls back, SSE resumes
        failNextDeleteWith503 = true;
        await page.getByTestId('classroom-account-menu-btn').click();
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
        await expect(page.getByTestId('classroom-lobby')).toBeVisible();
        await page.getByTestId('classroom-join-btn').click();
        await expect(page.getByTestId('classroom-live-stage')).toBeVisible();
        await expect.poll(() => presenceActions.includes('join')).toBe(true);

        // Trigger genuine 401 inside Live Classroom via opening Bảng chung (GET /classroom/scratchpad)
        forceNextScratchpad401 = true;
        await page.getByTestId('dock-scratchpad-btn').click();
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
    proxyServer.closeAllConnections?.();
    await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
  }
});

test('UAT-ISS-07: unauthenticated /dang-nhap sends X-Session-Probe: 1 and accepts 204 with zero console errors or HTTP >=400', async ({
  page,
}) => {
  const probeHeaders: Array<string | undefined> = [];
  const consoleErrors: string[] = [];
  const badResponses: Array<{ url: string; status: number }> = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400) badResponses.push({ url: res.url(), status: res.status() });
  });

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api\/v1/, '');
    if (path === '/auth/me') {
      const probe = req.headers()['x-session-probe'];
      probeHeaders.push(probe);
      if (probe === '1') {
        return route.fulfill({ status: 204, headers: { 'cache-control': 'no-store' }, body: '' });
      }
      return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/dang-nhap');
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
  expect(probeHeaders).toContain('1');
  expect(consoleErrors).toEqual([]);
  expect(badResponses).toEqual([]);
});

test('UAT-ISS-01, 04, 05, 06: live lesson status, PCE progress KPI, attendance live counter, single-row classroom controls, and booking + homework error_tags flow', async ({
  page,
}) => {
  const liveLesson = makeLiveLesson();
  const futureStart = new Date(Date.now() + 3 * 3_600_000).toISOString();
  const futureEnd = new Date(Date.now() + 4 * 3_600_000).toISOString();
  const newBookedLessonId = '00000000-0000-4000-8000-000000009199';
  const assignmentId = '00000000-0000-4000-8000-000000009177';
  const submissionId = '00000000-0000-4000-8000-000000009178';
  let currentRole: 'student' | 'teacher' = 'student';
  let assignmentGraded = false;
  const capturedReviewPayloads: Array<Record<string, unknown>> = [];
  const capturedAssignPayloads: Array<Record<string, unknown>> = [];
  const capturedTemplateAssignPayloads: Array<Record<string, unknown>> = [];
  const templateId = '00000000-0000-4000-8000-000000009170';
  let joinedAtIso: string | null = null;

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
      return route.fulfill({ json: currentRole === 'student' ? studentUser : teacherUser });
    }
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-round2' } });
    if (path === '/student/first-conversation')
      return route.fulfill({ json: { available: false } });
    if (path === '/teachers' || path === '/public/teachers') {
      return route.fulfill({
        json: {
          items: [
            {
              id: teacherId,
              display_name: teacherUser.display_name,
              bio: 'IELTS Mentor',
              timezone: 'Asia/Ho_Chi_Minh',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: new Date().toISOString(),
          counts: {
            total: 1,
            active: 1,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            pending_grading: 0,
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
              package_units: enrollment.package_units_snapshot,
              onboarding_policy: enrollment.onboarding_policy_snapshot,
              onboarding_status: enrollment.onboarding_status,
              status: enrollment.status,
              version: enrollment.version,
              available_lesson_units: 5,
              booked_lesson_units: 1,
              completed_lessons_count: 2,
              last_completed_lesson_at: null,
              next_scheduled_lesson_at: null,
              days_since_last_lesson: null,
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              risk_flags: [],
              created_at: enrollment.created_at,
            },
          ],
        },
      });
    }
    if (path === '/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/enrollments/${enrollmentId}`) return route.fulfill({ json: enrollment });
    if (path === `/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 5, reserved: 1, consumed: 2 } },
      });
    }
    if (path === `/enrollments/${enrollmentId}/booking-options`) {
      const earliest = new Date(Date.now() + 3600_000).toISOString();
      const latest = new Date(Date.now() + 28 * 86_400_000).toISOString();
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          teacher_id: teacherId,
          lesson_duration_minutes: 60,
          lesson_kind: 'regular',
          first_paid_lesson_mentor_only: false,
          first_payment_confirmed: true,
          earliest_slot: earliest,
          latest_slot: latest,
          min_weeks: 2,
          max_weeks: 4,
          default_weeks: 2,
          week_options: [2, 3, 4],
          credits: { available: 5, reserved: 1, consumed: 2 },
          single_block: null,
          series_block: null,
        },
      });
    }
    if (path === '/lesson-slots') {
      return route.fulfill({
        json: [
          {
            availability_id: '00000000-0000-4000-8000-000000009188',
            teacher_id: teacherId,
            starts_at: futureStart,
            ends_at: futureEnd,
          },
        ],
      });
    }
    if (path === '/lessons' && req.method() === 'POST') {
      return route.fulfill({
        status: 201,
        json: {
          ...liveLesson,
          id: newBookedLessonId,
          starts_at: futureStart,
          ends_at: futureEnd,
        },
      });
    }
    if (path === '/lessons') {
      return route.fulfill({ json: { items: [liveLesson], next_cursor: null } });
    }
    if (path === `/lessons/${lessonId}`) {
      return route.fulfill({ json: liveLesson });
    }
    if (path === `/lessons/${lessonId}/classroom/token`) {
      return route.fulfill({
        json: {
          mode: 'webrtc_p2p',
          provider: 'webrtc_p2p',
          session_id: '00000000-0000-4000-8000-000000009166',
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
      joinedAtIso ??= new Date(Date.now() - 5_000).toISOString();
      return route.fulfill({ json: { ok: true, peer_connected: false } });
    }
    if (path === `/lessons/${lessonId}/attendance-log`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          events: joinedAtIso
            ? [
                {
                  id: 'evt-join-1',
                  user_id: studentId,
                  role: 'student',
                  event_type: 'joined',
                  occurred_at: joinedAtIso,
                },
              ]
            : [],
          summary: {
            teacher: { total_present_seconds: 0 },
            student: { total_present_seconds: 0 },
          },
        },
      });
    }
    if (path === `/lessons/${lessonId}/classroom/scratchpad`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          shared_notes: '',
          vocab_items: [],
          version: 0,
          updated_by: null,
          updated_at: null,
        },
      });
    }
    if (path === `/enrollments/${enrollmentId}/progress`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          rubric_version: 'internal-v1',
          comparison_available: true,
          baseline: {
            id: '00000000-0000-4000-8000-000000009111',
            assessed_at: '2026-11-01T08:00:00Z',
            rubric_version: 'internal-v1',
            scores: [
              { skill: 'speaking', score: 60 },
              { skill: 'listening', score: 60 },
              { skill: 'reading', score: 60 },
              { skill: 'writing', score: 60 },
            ],
          },
          latest: {
            id: '00000000-0000-4000-8000-000000009112',
            assessed_at: '2026-12-01T08:00:00Z',
            rubric_version: 'internal-v1',
            scores: [
              { skill: 'speaking', score: 72 },
              { skill: 'listening', score: 72 },
              { skill: 'reading', score: 72 },
              { skill: 'writing', score: 72 },
            ],
          },
          skills: [
            { skill: 'speaking', baseline: 60, latest: 72, delta: 12 },
            { skill: 'listening', baseline: 60, latest: 72, delta: 12 },
            { skill: 'reading', baseline: 60, latest: 72, delta: 12 },
            { skill: 'writing', baseline: 60, latest: 72, delta: 12 },
          ],
          lessons: {
            scheduled: 1,
            completed: 2,
            no_show: 0,
            cancelled: 0,
          },
          assignments: {
            assigned: 1,
            submitted: 0,
            reviewed: 0,
            overdue: 0,
          },
        },
      });
    }
    if (path === '/rubrics') {
      return route.fulfill({
        json: {
          items: [
            {
              version: 'internal-v1',
              name: 'Thang 100 nội bộ',
              scale_min: 0,
              scale_max: 100,
              scale_step: 1,
              unit: 'điểm',
              review_status: 'approved',
            },
          ],
        },
      });
    }
    if (path === `/students/${studentId}`) {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: studentUser.display_name,
          contact: null,
          target_description: 'IELTS 7.0',
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
    }
    if (path === `/enrollments/${enrollmentId}/progress/timeline`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          points: [],
          homework_signals: [],
          summary: {
            total_points: 0,
            latest_overall: null,
            baseline_overall: null,
            delta_overall: null,
          },
        },
      });
    }
    if (path === `/enrollments/${enrollmentId}/stage-report`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/enrollments/${enrollmentId}/assessments`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/student/pce/roadmap') {
      return route.fulfill({
        json: {
          framework: {
            id: 'fw-1',
            enrollment_id: enrollmentId,
            entry_cefr: 'B1',
            target_cefr: 'B2',
            status: 'active',
            roadmap: {
              module_outlines: [
                { module_index: 1, title: 'Giao tiếp công việc', target_cefr: 'B1' },
              ],
            },
          },
          modules: [
            {
              id: 'mod-1',
              framework_id: 'fw-1',
              module_index: 1,
              title: 'Giao tiếp công việc',
              target_cefr: 'B1',
              learning_objectives: [],
              topics: [],
              status: 'approved',
              lessons: [
                {
                  id: 'pl-1',
                  lesson_index: 1,
                  booked_lesson_id: null,
                  title: 'Bài 1',
                  plan: {},
                  status: 'delivered',
                },
                {
                  id: 'pl-2',
                  lesson_index: 2,
                  booked_lesson_id: null,
                  title: 'Bài 2',
                  plan: {},
                  status: 'approved',
                },
                {
                  id: 'pl-3',
                  lesson_index: 3,
                  booked_lesson_id: null,
                  title: 'Bài 3',
                  plan: {},
                  status: 'outlined',
                },
              ],
            },
          ],
          packages: [],
        },
      });
    }
    if (path === '/assignments' && req.method() === 'POST') {
      const payload = req.postDataJSON() as Record<string, unknown>;
      capturedAssignPayloads.push(payload);
      return route.fulfill({
        status: 201,
        json: {
          id: assignmentId,
          enrollment_id: enrollmentId,
          lesson_id: null,
          teacher_id: teacherId,
          focus_skill: 'writing',
          title: String(payload.title ?? ''),
          instructions: String(payload.instructions ?? ''),
          due_at: String(payload.due_at ?? ''),
          action_due_at: String(payload.due_at ?? ''),
          submission_state: 'not_submitted',
          version: 1,
          created_at: new Date().toISOString(),
        },
      });
    }
    if (path === '/teaching-resources') {
      return route.fulfill({
        json: {
          items: [
            {
              id: templateId,
              owner_id: teacherId,
              kind: 'assignment_template',
              visibility: 'private',
              title: 'Mẫu Speaking IELTS Part 2',
              skill: 'speaking',
              cefr_level: 'B1',
              content_json: { instructions: 'Trình bày 2 phút về chủ đề công việc.' },
              tags: [],
              version: 1,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/assignments/from-template/${templateId}` && req.method() === 'POST') {
      const payload = req.postDataJSON() as Record<string, unknown>;
      capturedTemplateAssignPayloads.push(payload);
      return route.fulfill({
        status: 201,
        json: {
          id: '00000000-0000-4000-8000-000000009179',
          enrollment_id: enrollmentId,
          lesson_id: null,
          teacher_id: teacherId,
          focus_skill: 'speaking',
          title: String(payload.title ?? 'Mẫu Speaking IELTS Part 2'),
          instructions: String(payload.instructions ?? ''),
          due_at: String(payload.due_at ?? ''),
          action_due_at: String(payload.due_at ?? ''),
          submission_state: 'not_submitted',
          version: 1,
          created_at: new Date().toISOString(),
        },
      });
    }
    if (path === '/assignments') {
      if (url.searchParams.get('lesson_id') === lessonId) {
        return route.fulfill({
          json: {
            items: [
              {
                id: assignmentId,
                enrollment_id: enrollmentId,
                lesson_id: lessonId,
                teacher_id: teacherId,
                focus_skill: 'writing',
                title: 'IELTS Writing Task 2',
                instructions: 'Write 250 words.',
                due_at: futureEnd,
                action_due_at: futureEnd,
                submission_state: 'not_submitted',
                version: 1,
                created_at: new Date().toISOString(),
              },
            ],
            next_cursor: null,
          },
        });
      }
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === `/assignments/${assignmentId}`) {
      return route.fulfill({
        json: {
          id: assignmentId,
          enrollment_id: enrollmentId,
          lesson_id: null,
          teacher_id: teacherId,
          focus_skill: 'writing',
          title: 'IELTS Writing Task 2',
          instructions: 'Write 250 words.',
          due_at: futureEnd,
          action_due_at: futureEnd,
          submission_state: assignmentGraded ? 'reviewed' : 'submitted',
          version: assignmentGraded ? 2 : 1,
          created_at: new Date().toISOString(),
        },
      });
    }
    if (path === `/assignments/${assignmentId}/submission`) {
      return route.fulfill({
        json: {
          id: submissionId,
          assignment_id: assignmentId,
          answer_text: 'Sample essay paragraph.',
          answer_url: null,
          score: null,
          feedback: null,
          reviewed_by: null,
          submitted_at: new Date().toISOString(),
          reviewed_at: null,
          revision_request_id: null,
          revision_instructions: null,
          revision_due_at: null,
          version: 1,
        },
      });
    }
    if (path === `/assignments/${assignmentId}/submission-attempts`) {
      return route.fulfill({ json: { items: [], next_cursor: null, can_review: true } });
    }
    if (path === `/submissions/${submissionId}/reviews` && req.method() === 'POST') {
      const payload = req.postDataJSON() as Record<string, unknown>;
      capturedReviewPayloads.push(payload);
      assignmentGraded = true;
      return route.fulfill({
        status: 200,
        json: {
          id: submissionId,
          assignment_id: assignmentId,
          answer_text: 'Sample essay paragraph.',
          answer_url: null,
          score: Number(payload.score ?? 85),
          feedback: String(payload.feedback ?? ''),
          reviewed_by: teacherId,
          submitted_at: new Date().toISOString(),
          reviewed_at: new Date().toISOString(),
          revision_request_id: null,
          revision_instructions: null,
          revision_due_at: null,
          version: 2,
        },
      });
    }
    if (path === `/lessons/${lessonId}/learning-goals`) {
      return route.fulfill({
        json: { items: [], available_items: [], can_edit: false, version: 1 },
      });
    }
    if (
      path.endsWith('/attachments') ||
      path.includes('/goal-links') ||
      path.includes('/learning-plans')
    ) {
      return route.fulfill({ json: { items: [], next_cursor: null, storage_enabled: false } });
    }
    if (path.startsWith('/notifications')) {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path.startsWith('/chat/threads')) {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_total: 0 } });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.setViewportSize({ width: 1280, height: 720 });

  // 1. UAT-ISS-01: /student/lich-hoc shows "Đang diễn ra" for live scheduled lesson + lesson detail shows attached homework
  await page.goto(`/student/lich-hoc?ho-so=${enrollmentId}`);
  await expect(page.getByText('Đang diễn ra').first()).toBeVisible();

  await page.goto(`/student/lich-hoc/${lessonId}?ho-so=${enrollmentId}`);
  await expect(page.getByText('Bài tập của buổi học', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /IELTS Writing Task 2/ })).toHaveAttribute(
    'href',
    `/student/bai-tap/${assignmentId}?ho-so=${enrollmentId}`,
  );

  // 2. Booking confirmation renders direct "Xem buổi học vừa đặt" link
  await page.goto(`/student/lich-hoc?ho-so=${enrollmentId}&dat=1`);
  await expect(page.getByRole('heading', { name: /Đặt buổi học/ })).toBeVisible();
  if ((await page.locator('.time-grid button').count()) === 0) {
    const nextWeekBtn = page.getByRole('button', { name: 'Tuần sau' });
    if (await nextWeekBtn.isEnabled()) {
      await nextWeekBtn.click();
    }
  }
  await page.locator('.time-grid button').first().click();
  await page.getByRole('button', { name: 'Xác nhận đặt buổi', exact: true }).click();
  const viewBookedLink = page.getByRole('link', { name: 'Xem buổi học vừa đặt', exact: true });
  await expect(viewBookedLink).toBeVisible();
  await expect(viewBookedLink).toHaveAttribute(
    'href',
    new RegExp(`/student/lich-hoc/${newBookedLessonId}\\?ho-so=${enrollmentId}`),
  );

  // 3. UAT-ISS-04 & UAT-ISS-06 #8: /student/tien-bo shows PCE stage progress + 100% / 0%
  await page.goto(`/student/tien-bo?ho-so=${enrollmentId}`);
  await expect(page.getByText('Chặng 1 · 1/3 bài')).toBeVisible();
  await expect(page.getByText('Lộ trình B1 → B2 · Đang đi đúng hướng')).toBeVisible();
  await expect(page.getByText('100% / 0%')).toBeVisible();
  await expect(page.getByText('Chưa có lộ trình')).toHaveCount(0);

  // 4. UAT-ISS-05 & UAT-ISS-06 #2/#3/#4: /student/lop-hoc/:id at 1280x720
  await page.goto(`/student/lop-hoc/${lessonId}?ho-so=${enrollmentId}`);
  await expect(page.getByTestId('classroom-lobby')).toBeVisible();
  await page.getByTestId('classroom-join-btn').click();
  await expect(page.getByTestId('classroom-live-stage')).toBeVisible();
  await expect(page.getByText('Chờ giáo viên vào lớp')).toBeVisible();
  await expect(page.getByLabel('Thời gian có mặt')).toContainText(/HV \d{2}:(?:0[1-9]|[1-5]\d)/);
  const micBox = await page
    .getByRole('button', { name: /Micro đang bật|Đã tắt micro/ })
    .boundingBox();
  const leaveBox = await page.getByRole('button', { name: 'Rời phòng', exact: true }).boundingBox();
  expect(micBox).not.toBeNull();
  expect(leaveBox).not.toBeNull();
  expect(Math.abs((micBox?.y ?? 0) - (leaveBox?.y ?? 0))).toBeLessThanOrEqual(8);
  await page.getByTestId('dock-scratchpad-btn').click();
  await expect(page.getByPlaceholder('Từ / cụm từ (vd: follow up)')).toBeVisible();

  // 5. Switch to teacher: UAT-ISS-01 on /teacher/buoi-hoc/:id (single live badge, zero duplicate pills) + AssignForm default deadline + Grading with error_tags
  currentRole = 'teacher';
  await page.goto(`/teacher/buoi-hoc/${lessonId}`);
  await expect(page.locator('.lesson-live-badge')).toContainText('Đang diễn ra');
  await expect(page.locator('.lesson-overview .pill', { hasText: 'Đã đặt' })).toHaveCount(0);
  await expect(page.locator('.lesson-overview .pill', { hasText: 'Đang diễn ra' })).toHaveCount(0);

  // Teacher assigns homework from /teacher/bai-tap with prefilled future deadline
  await page.goto('/teacher/bai-tap');
  await page.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
  const dueVal = await page.getByLabel('Hạn nộp', { exact: true }).inputValue();
  expect(dueVal).toMatch(/^\d{4}-\d{2}-\d{2}T21:00$/);
  await page.getByLabel('Tên bài tập', { exact: true }).fill('IELTS Writing Task 2');
  await page.getByLabel('Yêu cầu', { exact: true }).fill('Write 250 words about education.');
  await page.getByRole('dialog').getByRole('button', { name: 'Giao bài tập', exact: true }).click();
  await expect.poll(() => capturedAssignPayloads.length).toBe(1);
  expect(capturedAssignPayloads[0]?.title).toBe('IELTS Writing Task 2');

  // Teacher assigns from template and can clear & replace the title cleanly
  await page.getByRole('button', { name: 'Giao từ mẫu', exact: true }).click();
  const tplDialog = page.getByRole('dialog');
  const tplTitleInput = tplDialog.getByLabel('Tên bài tập', { exact: true });
  await expect(tplTitleInput).toHaveValue('Mẫu Speaking IELTS Part 2');
  await tplTitleInput.fill('');
  await expect(tplTitleInput).toHaveValue('');
  await tplTitleInput.fill('Bài nói tùy chỉnh từ mẫu');
  await tplDialog.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
  await expect.poll(() => capturedTemplateAssignPayloads.length).toBe(1);
  expect(capturedTemplateAssignPayloads[0]?.title).toBe('Bài nói tùy chỉnh từ mẫu');

  // Teacher grades submission with error_tags and AssignmentDetail hides stale "Sửa / Gia hạn" button
  await page.goto(`/teacher/hoc-vien/bai-tap/${assignmentId}?ho-so=${enrollmentId}`);
  await expect(page.getByRole('button', { name: 'Sửa / Gia hạn', exact: true })).toBeVisible();
  await page.getByLabel('Điểm (0–100)', { exact: true }).fill('86');
  await page.getByLabel('Nhận xét', { exact: true }).fill('Good structure, review articles.');
  await page.getByRole('button', { name: 'Mạo từ (a/an/the)', exact: true }).click();
  await page.getByLabel('Thêm nhãn lỗi cụ thể', { exact: true }).fill('Dùng sai thì quá khứ đơn');
  await page.getByRole('button', { name: 'Thêm nhãn', exact: true }).click();
  await page.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
  await expect(page.getByText('Đã lưu điểm và gửi nhận xét cho học viên.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sửa / Gia hạn', exact: true })).toHaveCount(0);
  expect(capturedReviewPayloads[0]?.error_tags).toEqual([
    'Mạo từ (a/an/the)',
    'Dùng sai thì quá khứ đơn',
  ]);
});

test('UAT-ISS-03 & UAT-ISS-06 #1: chat send with SSE echo causes zero net::ERR_ABORTED and renders Vietnamese connection status', async ({
  browser,
  baseURL,
}) => {
  const upstreamOrigin = new URL(baseURL ?? 'http://127.0.0.1:4173');
  const threadId = '00000000-0000-4000-8000-000000009501';
  const openStreams = new Set<http.ServerResponse>();
  const messages: Array<{
    id: string;
    thread_id: string;
    sender_id: string;
    sender_name: string;
    sender_role: string;
    body: string;
    attachment_r2_key: string | null;
    attachment_name: string | null;
    created_at: string;
  }> = [
    {
      id: '00000000-0000-4000-8000-000000009510',
      thread_id: threadId,
      sender_id: teacherId,
      sender_name: teacherUser.display_name,
      sender_role: 'teacher',
      body: 'Chào em, hôm nay mình luyện Speaking nhé.',
      attachment_r2_key: null,
      attachment_name: null,
      created_at: new Date(Date.now() - 60_000).toISOString(),
    },
  ];
  let seq = 1;

  const proxyServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = reqUrl.pathname;
    if (path.startsWith('/api/v1/')) {
      const apiPath = path.replace(/^\/api\/v1/, '');
      if (apiPath === '/realtime/stream') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
        });
        res.write('retry: 3000\n: connected\n\n');
        openStreams.add(res);
        req.on('close', () => openStreams.delete(res));
        return;
      }
      const sendJson = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(body));
      };
      if (apiPath === '/auth/me') return sendJson(200, studentUser);
      if (apiPath === '/auth/csrf') return sendJson(200, { csrf_token: 'csrf-chat-echo' });
      if (apiPath === '/enrollments')
        return sendJson(200, { items: [enrollment], next_cursor: null });
      if (apiPath === `/enrollments/${enrollmentId}`) return sendJson(200, enrollment);
      if (apiPath === '/notifications')
        return sendJson(200, { items: [], next_cursor: null, unread_count: 0 });
      if (apiPath === '/chat/threads' && req.method === 'GET') {
        return sendJson(200, {
          items: [
            {
              id: threadId,
              enrollment_id: enrollmentId,
              counterpart_id: teacherId,
              counterpart_name: teacherUser.display_name,
              counterpart_role: 'teacher',
              course_title: enrollment.course_title_snapshot,
              last_message_preview: messages[messages.length - 1]?.body ?? null,
              last_message_at: messages[messages.length - 1]?.created_at ?? null,
              unread_count: 0,
            },
          ],
          next_cursor: null,
          unread_total: 0,
        });
      }
      if (apiPath === `/chat/threads/${threadId}/messages` && req.method === 'GET') {
        return sendJson(200, { items: messages, next_cursor: null });
      }
      if (apiPath === `/chat/threads/${threadId}/messages` && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { body?: string };
          const msg = {
            id: `00000000-0000-4000-8000-0000000095${String(10 + ++seq).padStart(2, '0')}`,
            thread_id: threadId,
            sender_id: studentId,
            sender_name: studentUser.display_name,
            sender_role: 'student',
            body: String(parsed.body ?? ''),
            attachment_r2_key: null,
            attachment_name: null,
            created_at: new Date().toISOString(),
          };
          messages.push(msg);
          // Emit SSE echo immediately like production Postgres LISTEN/NOTIFY does
          const sseData = JSON.stringify({
            type: 'chat.message',
            data: {
              thread_id: threadId,
              message_id: msg.id,
              sender_id: studentId,
              preview: msg.body,
            },
            emitted_at: msg.created_at,
          });
          for (const stream of openStreams) {
            if (!stream.writableEnded) {
              stream.write(`event: chat.message\ndata: ${sseData}\n\n`);
            }
          }
          sendJson(201, msg);
        });
        return;
      }
      if (apiPath === `/chat/threads/${threadId}/reads` && req.method === 'POST') {
        return sendJson(200, { ok: true, unread_count: 0 });
      }
      return sendJson(200, { items: [], next_cursor: null });
    }

    const proxyReq = http.request(
      {
        hostname: upstreamOrigin.hostname,
        port: upstreamOrigin.port || 80,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: upstreamOrigin.host },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 500, proxyRes.headers);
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

  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');

  const seenRequests = new Map<string, { url: string; method: string }>();
  const abortedChatRequests: Array<{ url: string; method: string; errorText: string }> = [];
  cdp.on('Network.requestWillBeSent', (event) => {
    seenRequests.set(event.requestId, { url: event.request.url, method: event.request.method });
  });
  cdp.on('Network.loadingFailed', (event) => {
    const info = seenRequests.get(event.requestId);
    if (info && info.url.includes('/api/v1/chat/')) {
      abortedChatRequests.push({ ...info, errorText: event.errorText });
    }
  });

  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${proxyOrigin}/student/tin-nhan?ho-so=${enrollmentId}`);
    await expect(page.getByText('Đã kết nối trực tiếp')).toBeVisible();
    await expect(page.getByText('Chào em, hôm nay mình luyện Speaking nhé.')).toBeVisible();

    const composer = page.getByPlaceholder(/Nhập tin nhắn/i);
    await composer.fill('Em đã sẵn sàng cho buổi học hôm nay ạ!');
    await page.getByRole('button', { name: 'Gửi tin nhắn', exact: true }).click();
    await expect(page.getByText('Em đã sẵn sàng cho buổi học hôm nay ạ!')).toHaveCount(1);
    await page.waitForTimeout(400);

    expect(abortedChatRequests).toEqual([]);
  } finally {
    for (const stream of [...openStreams]) {
      if (!stream.writableEnded) stream.end();
    }
    await context.close();
    proxyServer.closeAllConnections?.();
    await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
  }
});

test('RevisionForm and AI assignment suggestion panel prefill future deadlines, display viewer timezone, and convert non-Vietnam deadlines accurately', async ({
  page,
}) => {
  const teacherId = '00000000-0000-4000-8000-000000009601';
  const studentId = '00000000-0000-4000-8000-000000009602';
  const enrollmentId = '00000000-0000-4000-8000-000000009603';
  const assignmentId = '00000000-0000-4000-8000-000000009604';
  const submissionId = '00000000-0000-4000-8000-000000009605';
  const aiJobId = '00000000-0000-4000-8000-000000009606';
  const nowIso = new Date().toISOString();
  const futureDueIso = new Date(Date.now() + 7 * 86_400_000).toISOString();

  const teacherUser = {
    id: teacherId,
    display_name: 'Phạm Thu Hà',
    email: 'teacher-tz@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: nowIso,
  };
  const enrollment = {
    id: enrollmentId,
    student_id: studentId,
    student_display_name: 'Trần Minh Quân',
    mentor_id: teacherId,
    mentor_display_name: teacherUser.display_name,
    course_id: '00000000-0000-4000-8000-000000009610',
    course_code_snapshot: 'COMM-1V1-12',
    course_title_snapshot: 'Tiếng Anh Giao Tiếp 1–1',
    status: 'active',
    version: 1,
    created_at: nowIso,
  };
  const aiJobBase = {
    id: aiJobId,
    enrollment_id: enrollmentId,
    requested_by: teacherId,
    task_kind: 'assignment_suggestion',
    context_hash: 'hash-tz-1',
    status: 'succeeded',
    provider: 'fixture',
    model: 'fixture-v1',
    input_payload: {
      schema_version: 1,
      task_kind: 'assignment_suggestion',
      enrollment_id: enrollmentId,
      scope_label: 'Writing',
      rubric_version: 'internal-v1',
      plan_snapshot: {
        plan_id: '00000000-0000-4000-8000-000000009611',
        revision: 1,
        version: 1,
        goal: 'Cải thiện viết luận IELTS Task 2',
        items: [
          {
            item_id: '00000000-0000-4000-8000-000000009612',
            skill: 'writing',
            objective: 'Viết đoạn thân bài kèm dẫn chứng cụ thể',
            target_score: 80,
            target_date: null,
            stage_status: 'in_progress',
            goal_requirement: null,
          },
        ],
      },
      assignment: null,
      submission: null,
    },
    output_payload: {
      task_kind: 'assignment_suggestion',
      title: 'Viết đoạn văn về học trực tuyến',
      instructions: 'Viết 150 từ nêu 2 lợi ích và 1 ví dụ thực tế.',
      skill: 'writing',
      writing_task_type: 'general_writing',
      suggested_due_days: 4,
      linked_goal_item_ids: ['00000000-0000-4000-8000-000000009612'],
      rationale: 'Phù hợp mục tiêu viết hiện tại của học viên.',
      usage: { input_tokens: 100, output_tokens: 120, latency_ms: 80 },
    },
    error_code: null,
    error_message: null,
    attempt_count: 1,
    started_at: nowIso,
    finished_at: nowIso,
    version: 1,
    created_at: nowIso,
    updated_at: nowIso,
    decision: null,
  };

  const capturedRevisionPayloads: Array<Record<string, unknown>> = [];
  const capturedAiDecisionPayloads: Array<Record<string, unknown>> = [];
  const capturedExamAssignPayloads: Array<Record<string, unknown>> = [];
  const aiJobId2 = '00000000-0000-4000-8000-000000009619';
  const examPaperId = '00000000-0000-4000-8000-000000009640';
  let activeAiJobId = aiJobId;

  await page.addInitScript(() => {
    window.localStorage.setItem('fluentduo:timezone', 'Asia/Tokyo');
  });

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (path === '/auth/me') {
      return route.fulfill({ json: teacherUser });
    }
    if (path === '/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'csrf-tz-test' } });
    }
    if (path === '/realtime/stream') {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body: 'retry: 3000\n: connected\n\n',
      });
    }
    if (path === '/teachers' || path === '/public/teachers') {
      return route.fulfill({
        json: {
          items: [
            {
              id: teacherId,
              display_name: teacherUser.display_name,
              bio: 'IELTS Mentor',
              timezone: 'Asia/Tokyo',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: nowIso,
          counts: {
            total: 1,
            active: 1,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            pending_grading: 0,
            due_reassessments: 0,
            awaiting_onboarding: 0,
            closed: 0,
          },
          items: [
            {
              enrollment_id: enrollmentId,
              student_id: studentId,
              student_name: 'Trần Minh Quân',
              mentor_id: teacherId,
              course_id: enrollment.course_id,
              course_title: enrollment.course_title_snapshot,
              package_units: 12,
              onboarding_policy: 'flexible',
              onboarding_status: 'completed',
              status: enrollment.status,
              version: enrollment.version,
              available_lesson_units: 8,
              booked_lesson_units: 0,
              completed_lessons_count: 2,
              last_completed_lesson_at: null,
              next_scheduled_lesson_at: null,
              days_since_last_lesson: null,
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              risk_flags: [],
              created_at: nowIso,
            },
          ],
        },
      });
    }
    if (path === '/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: enrollment });
    }
    if (path === `/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 8, reserved: 0, consumed: 2 } },
      });
    }
    if (path === `/enrollments/${enrollmentId}/credits`) {
      return route.fulfill({ json: { available: 8, reserved: 0, consumed: 2, total: 10 } });
    }
    if (path === '/rubrics') {
      return route.fulfill({
        json: {
          items: [
            {
              version: 'internal-v1',
              name: 'Thang nội bộ 0-100',
              scale_min: 0,
              scale_max: 100,
              step: 1,
              unit_label: 'điểm',
              skills: ['listening', 'speaking', 'reading', 'writing'],
              criteria: [],
              is_default: true,
              deprecated: false,
            },
          ],
        },
      });
    }
    if (path === `/enrollments/${enrollmentId}/ai-consent`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          allowed: true,
          updated_at: nowIso,
          updated_by: studentId,
          version: 1,
        },
      });
    }
    if (path === '/ai-jobs' && req.method() === 'GET') {
      const currentJob =
        activeAiJobId === aiJobId ? aiJobBase : { ...aiJobBase, id: aiJobId2, decision: null };
      return route.fulfill({
        json: {
          items: [currentJob],
          next_cursor: null,
          ai_enabled: true,
          execution_mode: 'fixture',
          provider: 'fixture',
          model: 'fixture-v1',
          daily_limit: 20,
          used_today: 1,
        },
      });
    }
    if (
      (path === `/ai-jobs/${aiJobId}/decisions` || path === `/ai-jobs/${aiJobId2}/decisions`) &&
      req.method() === 'POST'
    ) {
      const payload = req.postDataJSON() as Record<string, unknown>;
      capturedAiDecisionPayloads.push(payload);
      const jobIdForDecision = path.includes(aiJobId2) ? aiJobId2 : aiJobId;
      const decision = {
        id: '00000000-0000-4000-8000-000000009620',
        job_id: jobIdForDecision,
        decided_by: teacherId,
        decision: String(payload.decision ?? 'accepted'),
        target_entity_type: 'assignment',
        target_entity_id: assignmentId,
        reason: '',
        created_at: nowIso,
      };
      const edits = payload.assignment_edits as Record<string, unknown> | undefined;
      const effectiveDue = String(edits?.due_at ?? payload.due_at ?? '');
      return route.fulfill({
        status: 201,
        json: {
          job: { ...aiJobBase, id: jobIdForDecision, decision },
          decision,
          target_entity_type: 'assignment',
          target_entity_id: assignmentId,
          created_assignment: {
            id: assignmentId,
            enrollment_id: enrollmentId,
            lesson_id: null,
            teacher_id: teacherId,
            focus_skill: 'writing',
            title: String(edits?.title ?? 'Viết đoạn văn về học trực tuyến'),
            instructions: String(
              edits?.instructions ?? 'Viết 150 từ nêu 2 lợi ích và 1 ví dụ thực tế.',
            ),
            due_at: effectiveDue,
            action_due_at: effectiveDue,
            submission_state: 'not_submitted',
            version: 1,
            created_at: nowIso,
          },
          created_plan: null,
          reviewed_submission: null,
        },
      });
    }
    const examPaperDetail = {
      id: examPaperId,
      title: 'Đề kiểm tra IELTS Writing Mini',
      summary: 'Bài kiểm tra giữa kỳ',
      exam_track: 'ielts',
      cefr_level: 'B2',
      duration_minutes: 20,
      pass_percent: 70,
      status: 'draft',
      version: 1,
      attachments: [],
      questions: [
        {
          id: '00000000-0000-4000-8000-000000009641',
          question_order: 1,
          skill: 'reading',
          question_type: 'mcq_single',
          prompt: 'Choose the best summary sentence.',
          passage_text: 'Remote work reduces commuting time.',
          audio_url: null,
          options: [
            { key: 'A', label: 'It cuts daily travel time.' },
            { key: 'B', label: 'It increases traffic.' },
          ],
          correct_answer: 'A',
          explanation: 'Commuting refers to daily travel.',
          points: 10,
          topic_tag: 'Work',
          cefr_level: 'B2',
          rubric_json: null,
        },
      ],
    };
    if (path === `/exams/papers/${examPaperId}` && req.method() === 'GET') {
      return route.fulfill({ json: examPaperDetail });
    }
    if (path === `/exams/teacher/papers/${examPaperId}` && req.method() === 'PATCH') {
      return route.fulfill({
        json: {
          ...examPaperDetail,
          version: 2,
        },
      });
    }
    if (
      path === `/exams/teacher/papers/${examPaperId}/publish-and-assign` &&
      req.method() === 'POST'
    ) {
      const payload = req.postDataJSON() as Record<string, unknown>;
      capturedExamAssignPayloads.push(payload);
      return route.fulfill({
        status: 201,
        json: {
          paper: { version: 3, status: 'published' },
          assignments: [{ id: '00000000-0000-4000-8000-000000009642' }],
        },
      });
    }
    if (path === `/assignments/${assignmentId}`) {
      return route.fulfill({
        json: {
          id: assignmentId,
          enrollment_id: enrollmentId,
          lesson_id: null,
          teacher_id: teacherId,
          focus_skill: 'writing',
          title: 'IELTS Writing Task 2',
          instructions: 'Write 250 words.',
          due_at: futureDueIso,
          action_due_at: futureDueIso,
          submission_state: 'reviewed',
          version: 2,
          created_at: nowIso,
        },
      });
    }
    if (path === `/assignments/${assignmentId}/submission`) {
      return route.fulfill({
        json: {
          id: submissionId,
          assignment_id: assignmentId,
          answer_text: 'Draft essay answer.',
          answer_url: null,
          score: 65,
          feedback: 'Cần bổ sung dẫn chứng cụ thể.',
          reviewed_by: teacherId,
          submitted_at: nowIso,
          reviewed_at: nowIso,
          revision_request_id: null,
          revision_instructions: null,
          revision_due_at: null,
          version: 2,
        },
      });
    }
    if (path === `/assignments/${assignmentId}/submission-attempts`) {
      return route.fulfill({ json: { items: [], next_cursor: null, can_review: true } });
    }
    if (path === `/submissions/${submissionId}/revision-requests` && req.method() === 'POST') {
      const payload = req.postDataJSON() as Record<string, unknown>;
      capturedRevisionPayloads.push(payload);
      return route.fulfill({
        status: 201,
        json: {
          id: '00000000-0000-4000-8000-000000009630',
          submission_id: submissionId,
          requested_by: teacherId,
          instructions: String(payload.instructions ?? ''),
          due_at: String(payload.due_at ?? ''),
          status: 'open',
          fulfilled_at: null,
          cancelled_at: null,
          cancellation_reason: null,
          created_at: nowIso,
        },
      });
    }
    if (path === `/enrollments/${enrollmentId}/pce-roadmap`) {
      return route.fulfill({ json: { framework: null, modules: [], packages: [] } });
    }
    if (path === `/enrollments/${enrollmentId}/placement-assessment`) {
      return route.fulfill({ json: { session: null } });
    }
    if (
      path.startsWith('/assignments') ||
      path.startsWith('/lessons') ||
      path.startsWith('/learning-plans') ||
      path.startsWith('/assessments') ||
      path.startsWith('/notifications') ||
      path.startsWith('/chat/threads') ||
      path.endsWith('/attachments') ||
      path.includes('/goal-links')
    ) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          unread_count: 0,
          unread_total: 0,
          storage_enabled: false,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. RevisionForm: prefilled default deadline, Asia/Tokyo (GMT+9) help text, past validation, and UTC conversion
  await page.goto(`/teacher/hoc-vien/bai-tap/${assignmentId}?ho-so=${enrollmentId}`);
  await page.getByRole('button', { name: 'Yêu cầu sửa bài', exact: true }).click();
  const revisionDialog = page.getByRole('dialog', { name: 'Yêu cầu sửa bài', exact: true });
  await expect(revisionDialog).toContainText('Asia/Tokyo (GMT+9)');
  await expect(revisionDialog).not.toContainText('Giờ Việt Nam');

  const revisionDueInput = revisionDialog.getByLabel('Hạn nộp bản sửa', { exact: true });
  const prefilledRevisionDue = await revisionDueInput.inputValue();
  expect(prefilledRevisionDue).toMatch(/^\d{4}-\d{2}-\d{2}T21:00$/);

  await revisionDialog
    .getByLabel('Nội dung cần sửa', { exact: true })
    .fill('Bổ sung thêm 1 ví dụ thực tế cho đoạn thân bài 2.');
  await revisionDueInput.fill('2020-01-01T10:00');
  await revisionDialog.getByRole('button', { name: 'Gửi yêu cầu sửa bài', exact: true }).click();
  await expect(revisionDialog).toContainText('Chọn hạn sửa sau thời điểm hiện tại.');
  expect(capturedRevisionPayloads).toHaveLength(0);

  await revisionDueInput.fill('2027-06-15T18:00');
  await revisionDialog.getByRole('button', { name: 'Gửi yêu cầu sửa bài', exact: true }).click();
  await expect.poll(() => capturedRevisionPayloads.length).toBe(1);
  // 2027-06-15T18:00 in Asia/Tokyo (UTC+9) MUST convert to 2027-06-15T09:00:00.000Z (not 11:00:00.000Z)
  expect(capturedRevisionPayloads[0]?.due_at).toBe('2027-06-15T09:00:00.000Z');

  // 2. AI assignment suggestion form: label "Hạn nộp" + Asia/Tokyo (GMT+9) help, past validation, and UTC conversion
  await page.goto(`/teacher/hoc-vien?ho-so=${enrollmentId}`);
  const aiAssignRegion = page.getByRole('region', {
    name: 'Trợ lý AI gợi ý bài tập',
    exact: true,
  });
  await expect(aiAssignRegion).toContainText('Asia/Tokyo (GMT+9)');
  await expect(aiAssignRegion).not.toContainText('Hạn nộp (giờ Việt Nam)');

  const aiDueInput = aiAssignRegion.getByLabel('Hạn nộp', { exact: true });
  await expect(aiDueInput).toHaveValue(/^\d{4}-\d{2}-\d{2}T21:00$/);

  await aiDueInput.fill('2020-01-01T10:00');
  await aiAssignRegion
    .getByRole('button', { name: 'Phê duyệt & Giao bài tập', exact: true })
    .click();
  await expect(aiAssignRegion).toContainText('Hãy chọn hạn nộp sau thời điểm hiện tại.');
  expect(capturedAiDecisionPayloads).toHaveLength(0);

  await aiDueInput.fill('2027-06-18T18:00');
  await aiAssignRegion
    .getByRole('button', { name: 'Phê duyệt & Giao bài tập', exact: true })
    .click();
  await expect.poll(() => capturedAiDecisionPayloads.length).toBe(1);
  // 2027-06-18T18:00 in Asia/Tokyo (UTC+9) MUST convert to 2027-06-18T09:00:00.000Z (not 11:00:00.000Z)
  expect(capturedAiDecisionPayloads[0]?.decision).toBe('accepted');
  expect(capturedAiDecisionPayloads[0]?.due_at).toBe('2027-06-18T09:00:00.000Z');

  // 3. AI assignment suggestion accepted_with_edits path (edited title + Asia/Tokyo deadline)
  activeAiJobId = aiJobId2;
  await page.reload();
  const aiAssignRegionEdited = page.getByRole('region', {
    name: 'Trợ lý AI gợi ý bài tập',
    exact: true,
  });
  await aiAssignRegionEdited
    .getByLabel('Tên bài tập (có thể sửa trước khi giao)', { exact: true })
    .fill('Bài viết có chỉnh sửa (Tokyo TZ)');
  await aiAssignRegionEdited.getByLabel('Hạn nộp', { exact: true }).fill('2027-06-19T18:00');
  await aiAssignRegionEdited
    .getByRole('button', { name: 'Phê duyệt & Giao bài tập', exact: true })
    .click();
  await expect.poll(() => capturedAiDecisionPayloads.length).toBe(2);
  expect(capturedAiDecisionPayloads[1]?.decision).toBe('accepted_with_edits');
  expect(
    (capturedAiDecisionPayloads[1]?.assignment_edits as Record<string, unknown> | undefined)
      ?.due_at,
  ).toBe('2027-06-19T09:00:00.000Z');

  // 4. Teacher Exam Generator publish-and-assign modal deadline under Asia/Tokyo (GMT+9)
  await page.goto(`/teacher/de-thi/tao-de?paperId=${examPaperId}`);
  await page.getByRole('button', { name: 'Xuất bản & Giao học viên', exact: true }).click();
  const examDialog = page.getByRole('dialog', {
    name: 'Xuất bản & Giao đề cho học viên',
    exact: true,
  });
  await expect(examDialog).toContainText('Asia/Tokyo (GMT+9)');
  const examDueInput = examDialog.getByLabel('Hạn nộp (tùy chọn)', { exact: true });
  await examDueInput.fill('2020-01-01T10:00');
  await examDialog.getByRole('button', { name: /Xuất bản & Giao \(1\)/ }).click();
  await expect(examDialog).toContainText('Hãy chọn hạn nộp sau thời điểm hiện tại.');
  expect(capturedExamAssignPayloads).toHaveLength(0);

  await examDueInput.fill('2027-06-20T18:00');
  await examDialog.getByRole('button', { name: /Xuất bản & Giao \(1\)/ }).click();
  await expect.poll(() => capturedExamAssignPayloads.length).toBe(1);
  expect(capturedExamAssignPayloads[0]?.due_at).toBe('2027-06-20T09:00:00.000Z');
});

test('RETEST-ISS-01..05: booking confirmation scrolls into view, teacher timeline auto-scrolls with period jumps, student dashboard highlights live classroom CTA, teacher scratchpad stacks vocab inputs, and duplicate notification minute is suppressed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const liveStart = new Date(now - 20 * 60_000).toISOString();
  const liveEnd = new Date(now + 40 * 60_000).toISOString();

  // Build deterministic VN-day timestamps inside the current VN week so the teacher timeline always has Morning, Afternoon, and Evening slots
  const vnToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now));
  const vnMidnightMs = Date.parse(`${vnToday}T00:00:00+07:00`);
  const morningStart = new Date(vnMidnightMs + 10 * 3600_000).toISOString();
  const morningEnd = new Date(vnMidnightMs + 11 * 3600_000).toISOString();
  const afternoonStart = new Date(vnMidnightMs + 15 * 3600_000).toISOString();
  const afternoonEnd = new Date(vnMidnightMs + 16 * 3600_000).toISOString();
  const eveningStart = new Date(vnMidnightMs + 19 * 3600_000 + 57 * 60_000).toISOString();
  const eveningEnd = new Date(vnMidnightMs + 20 * 3600_000 + 57 * 60_000).toISOString();
  const nextDaySlotStart = new Date(vnMidnightMs + 24 * 3600_000 + 10 * 3600_000).toISOString();
  const nextDaySlotEnd = new Date(vnMidnightMs + 24 * 3600_000 + 11 * 3600_000).toISOString();

  const newBookedLessonId = '00000000-0000-4000-8000-000000009701';
  const morningLessonId = '00000000-0000-4000-8000-000000009702';
  const afternoonLessonId = '00000000-0000-4000-8000-000000009703';
  const eveningLessonId = '00000000-0000-4000-8000-000000009704';
  let currentRole: 'student' | 'teacher' = 'student';

  const liveLessonRow = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    starts_at: liveStart,
    ends_at: liveEnd,
    status: 'scheduled',
    meeting_url: 'https://meet.google.com/retest-live',
    course_title_snapshot: 'Tiếng Anh Giao Tiếp 1–1',
    version: 1,
  };
  const teacherWeekLessons = [
    {
      ...liveLessonRow,
      id: morningLessonId,
      starts_at: morningStart,
      ends_at: morningEnd,
      status: 'completed',
    },
    {
      ...liveLessonRow,
      id: afternoonLessonId,
      starts_at: afternoonStart,
      ends_at: afternoonEnd,
      status: 'completed',
    },
    {
      ...liveLessonRow,
      id: eveningLessonId,
      starts_at: eveningStart,
      ends_at: eveningEnd,
      status: 'completed',
    },
  ];
  const eveningOnlyLessons = [
    {
      ...liveLessonRow,
      id: eveningLessonId,
      starts_at: eveningStart,
      ends_at: eveningEnd,
      status: 'completed',
    },
  ];
  let useEveningOnlyTeacherLessons = true;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (path === '/realtime/stream') {
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: 'retry: 60000\n: ok\n\n',
      });
    }
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'retest-csrf' } });
    if (path === '/auth/me') {
      return route.fulfill({ json: currentRole === 'student' ? studentUser : teacherUser });
    }
    if (path === '/student/first-conversation')
      return route.fulfill({ json: { available: false } });
    if (path === '/scheduling/limits') {
      return route.fulfill({
        json: { min_availability_ms: 1_800_000, max_range_ms: 2_592_000_000 },
      });
    }
    if (path === '/teachers') {
      return route.fulfill({
        json: {
          items: [
            {
              id: teacherId,
              display_name: teacherUser.display_name,
              timezone: 'Asia/Ho_Chi_Minh',
              bio: null,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/students/${studentId}`) {
      return route.fulfill({
        json: {
          id: studentId,
          display_name: 'Nguyễn Gia Bảo',
          email: studentUser.email,
          timezone: 'Asia/Ho_Chi_Minh',
        },
      });
    }
    if (path === '/enrollments') {
      return route.fulfill({
        json: {
          items: [{ ...enrollment, student_display_name: 'Nguyễn Gia Bảo' }],
          next_cursor: null,
        },
      });
    }
    if (path === `/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: { ...enrollment, student_display_name: 'Nguyễn Gia Bảo' } });
    }
    if (path === `/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 9, reserved: 2, consumed: 1 },
          detailed_totals: {
            available: 9,
            lesson_reserved: 2,
            consumed: 1,
            refund_held: 0,
            refunded: 0,
          },
        },
      });
    }
    if (path === `/enrollments/${enrollmentId}/booking-options`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          teacher_id: teacherId,
          credits: { available: 9, reserved: 2, consumed: 1 },
          first_payment_confirmed: true,
          first_paid_lesson_mentor_only: false,
          lesson_duration_minutes: 60,
          earliest_slot: nextDaySlotStart,
          latest_slot: new Date(vnMidnightMs + 28 * 24 * 3600_000).toISOString(),
          default_weeks: 2,
          min_weeks: 2,
          max_weeks: 4,
          single_block: null,
          series_block: null,
        },
      });
    }
    if (path === '/lesson-slots') {
      return route.fulfill({
        json: [
          {
            availability_id: '00000000-0000-4000-8000-000000009711',
            teacher_id: teacherId,
            starts_at: nextDaySlotStart,
            ends_at: nextDaySlotEnd,
          },
        ],
      });
    }
    if (path === '/lessons' && req.method() === 'POST') {
      return route.fulfill({
        status: 201,
        json: {
          ...liveLessonRow,
          id: newBookedLessonId,
          starts_at: nextDaySlotStart,
          ends_at: nextDaySlotEnd,
        },
      });
    }
    if (path === '/lessons') {
      return route.fulfill({
        json: {
          items:
            currentRole === 'student'
              ? [liveLessonRow]
              : useEveningOnlyTeacherLessons
                ? eveningOnlyLessons
                : teacherWeekLessons,
          next_cursor: null,
        },
      });
    }
    if (path === `/lessons/${lessonId}`) {
      return route.fulfill({ json: liveLessonRow });
    }
    if (path === `/lessons/${lessonId}/classroom/token`) {
      return route.fulfill({
        json: {
          mode: 'webrtc_p2p',
          provider: 'webrtc_p2p',
          session_id: '00000000-0000-4000-8000-000000009720',
          room_id: `lesson:${lessonId}`,
          participant_role: currentRole,
          peer_connected: false,
          room_url: null,
          token: null,
          ice_servers: [],
          expires_at: new Date(now + 3600_000).toISOString(),
        },
      });
    }
    if (path === `/lessons/${lessonId}/classroom/presence`) {
      return route.fulfill({ json: { ok: true, peer_connected: false } });
    }
    if (path === `/lessons/${lessonId}/classroom/scratchpad`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          shared_notes: '',
          vocab_items: [],
          version: 0,
          updated_by: null,
          updated_at: null,
        },
      });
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
    if (path === '/notifications') {
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000009731',
              lesson_id: null,
              title: 'Bài tập đã được chấm điểm',
              body: 'Giáo viên đã chấm điểm (90/100) cho bài nói.',
              due_at: '2026-12-10T13:33:12.000Z',
              status: 'delivered',
              delivered_at: '2026-12-10T13:33:12.000Z',
              read_at: null,
              created_at: '2026-12-10T13:33:12.000Z',
              action_url: `/student/bai-tap/${lessonId}`,
              entity_type: 'assignment',
              entity_id: lessonId,
            },
            {
              id: '00000000-0000-4000-8000-000000009732',
              lesson_id: lessonId,
              title: 'Nhắc lịch học (trước 24 giờ)',
              body: 'Bạn có buổi học ngày mai.',
              due_at: '2026-12-10T12:00:00.000Z',
              status: 'delivered',
              delivered_at: '2026-12-10T12:03:00.000Z',
              read_at: null,
              created_at: '2026-12-09T12:00:00.000Z',
              action_url: `/student/lich-hoc/${lessonId}`,
              entity_type: 'lesson',
              entity_id: lessonId,
            },
          ],
          next_cursor: null,
          unread_count: 2,
        },
      });
    }
    if (path === '/teacher/teaching-summary') {
      return route.fulfill({
        json: { month: vnToday.slice(0, 7), completed_lessons: 3, taught_hours: 3 },
      });
    }
    if (path === '/teacher-availabilities' || path === '/substitute-requests') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/teacher/roster') {
      return route.fulfill({ json: { as_of: nowIso, counts: { total: 1 }, items: [] } });
    }
    if (path === `/enrollments/${enrollmentId}/progress`) {
      return route.fulfill({
        json: {
          rubric_version: 'internal-v1',
          baseline: null,
          latest: null,
          skills: [],
          lessons: { completed: 1, scheduled: 1, no_show: 0, cancelled: 0 },
          assignments: { total: 0, submitted: 0, reviewed: 0, average_score: null },
        },
      });
    }
    if (path === '/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          recommendations: [],
          weakest_skills: [],
          due_review_count: 0,
          daily_used: 0,
          daily_limit: 10,
        },
      });
    }
    if (path === '/ai-practice/study-summary') {
      return route.fulfill({
        json: {
          as_of_date: vnToday,
          activity_heatmap: [],
          skill_progress: [],
          roadmap: { completed_goals: 0, total_goals: 0 },
        },
      });
    }
    if (path === `/enrollments/${enrollmentId}/pce-roadmap`) {
      return route.fulfill({ json: { framework: null, modules: [], packages: [] } });
    }
    if (path === `/enrollments/${enrollmentId}/placement-assessment`) {
      return route.fulfill({ json: { session: null } });
    }
    return route.fulfill({
      json: { items: [], next_cursor: null, unread_count: 0, unread_total: 0 },
    });
  });

  // 1. RETEST-ISS-03: Student dashboard highlights live lesson badge and direct classroom CTA
  await page.goto(`/student?ho-so=${enrollmentId}`);
  const liveBadge = page.getByTestId('dashboard-live-lesson-badge');
  await expect(liveBadge).toBeVisible();
  await expect(liveBadge).toContainText('Đang diễn ra');
  const enterLiveCta = page.getByRole('link', { name: 'Vào lớp đang diễn ra', exact: true });
  await expect(enterLiveCta).toBeVisible();
  await expect(enterLiveCta).toHaveAttribute(
    'href',
    `/student/lop-hoc/${lessonId}?ho-so=${enrollmentId}`,
  );

  // 2. RETEST-ISS-01: Booking confirmation banner scrolls cleanly into viewport after confirming a slot
  await page.goto(`/student/lich-hoc?ho-so=${enrollmentId}&dat=1`);
  const firstSlotBtn = page.locator('.time-grid button').first();
  await expect(firstSlotBtn).toBeVisible();
  await firstSlotBtn.scrollIntoViewIfNeeded();
  await firstSlotBtn.click();
  await page.getByRole('button', { name: 'Xác nhận đặt buổi', exact: true }).click();
  const confirmationBanner = page.getByTestId('booking-confirmation');
  await expect(confirmationBanner).toBeVisible();
  await expect
    .poll(async () => {
      return confirmationBanner.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight;
      });
    })
    .toBe(true);

  // 3. RETEST-ISS-05: Notifications hide duplicate "Đã gửi:" on instant notifications, keep it on delayed reminders
  await page.goto('/student/thong-bao');
  const instantCard = page.locator('li', { hasText: 'Bài tập đã được chấm điểm' });
  await expect(instantCard).toBeVisible();
  await expect(instantCard).not.toContainText('Đã gửi:');
  const delayedCard = page.locator('li', { hasText: 'Nhắc lịch học (trước 24 giờ)' });
  await expect(delayedCard).toBeVisible();
  await expect(delayedCard).toContainText('Đã gửi:');

  // 4. RETEST-ISS-02: Teacher timeline auto-scrolls to evening lessons, keeps total width <= 1520px, renders readable blocks, and exposes Sáng/Chiều/Tối jumps
  currentRole = 'teacher';
  await page.goto('/teacher');
  const gridScroll = page.locator('.schedule-grid-scroll');
  await expect(gridScroll).toBeVisible();
  await expect.poll(async () => gridScroll.evaluate((el) => el.scrollLeft)).toBeGreaterThan(200);
  const eveningBlock = page.locator('.schedule-block').first();
  await expect(eveningBlock).toBeVisible();
  const timelineWidth = await page
    .locator('.schedule-timeline')
    .evaluate((el) => Math.round(el.getBoundingClientRect().width));
  expect(timelineWidth).toBeLessThanOrEqual(1520);

  // Also test Sáng / Chiều / Tối quick-jump buttons + readable 1-hour block label without clipping
  useEveningOnlyTeacherLessons = false;
  await page.reload();
  const periodGroup = page.getByRole('group', { name: 'Nhảy nhanh khung giờ', exact: true });
  await expect(periodGroup).toBeVisible();
  const morningCopyOverflow = await page
    .locator('.schedule-block .schedule-block-copy')
    .first()
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(morningCopyOverflow).toBeLessThanOrEqual(0);
  await periodGroup.getByRole('button', { name: /Tối/ }).click();
  await expect.poll(async () => gridScroll.evaluate((el) => el.scrollLeft)).toBeGreaterThan(200);
  await expect(periodGroup.getByRole('button', { name: /Tối/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await periodGroup.getByRole('button', { name: /Chiều/ }).click();
  await expect(periodGroup.getByRole('button', { name: /Chiều/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await periodGroup.getByRole('button', { name: /Sáng/ }).click();
  await expect.poll(async () => gridScroll.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(periodGroup.getByRole('button', { name: /Sáng/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Verify Chiều stays active and distinct from Tối on wide 1440x900 desktop too
  await page.setViewportSize({ width: 1440, height: 900 });
  await periodGroup.getByRole('button', { name: /Chiều/ }).click();
  await expect
    .poll(async () =>
      gridScroll.evaluate((el) => {
        const max = el.scrollWidth - el.clientWidth;
        return el.scrollLeft > 0 && el.scrollLeft < max - 8;
      }),
    )
    .toBe(true);
  await expect(periodGroup.getByRole('button', { name: /Chiều/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(periodGroup.getByRole('button', { name: /Tối/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.setViewportSize({ width: 1280, height: 720 });

  // 5. RETEST-ISS-04: Teacher classroom scratchpad stacks ALL 3 vocab inputs full-width at 1280x720 with zero placeholder clipping
  await page.goto(`/teacher/lop-hoc/${lessonId}`);
  await expect(page.getByTestId('classroom-lobby')).toBeVisible();
  await page.getByTestId('classroom-join-btn').click();
  await expect(page.getByTestId('classroom-live-stage')).toBeVisible();
  await page.getByTestId('dock-scratchpad-btn').click();
  const termInput = page.getByPlaceholder('Từ / cụm từ (vd: follow up)');
  const meaningInput = page.getByPlaceholder('Nghĩa (không bắt buộc)');
  const exampleInput = page.getByPlaceholder('Câu ví dụ ngắn (không bắt buộc)');
  await expect(termInput).toBeVisible();
  await expect(meaningInput).toBeVisible();
  await expect(exampleInput).toBeVisible();
  const termBox = await termInput.boundingBox();
  const meaningBox = await meaningInput.boundingBox();
  const exampleBox = await exampleInput.boundingBox();
  expect(termBox).not.toBeNull();
  expect(meaningBox).not.toBeNull();
  expect(exampleBox).not.toBeNull();
  expect(termBox?.width ?? 0).toBeGreaterThanOrEqual(240);
  expect(meaningBox?.width ?? 0).toBeGreaterThanOrEqual(240);
  expect(exampleBox?.width ?? 0).toBeGreaterThanOrEqual(240);
  expect(meaningBox?.y ?? 0).toBeGreaterThan((termBox?.y ?? 0) + (termBox?.height ?? 0) - 2);
  expect(exampleBox?.y ?? 0).toBeGreaterThan((meaningBox?.y ?? 0) + (meaningBox?.height ?? 0) - 2);
  const maxPlaceholderClipPx = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return 0;
    const inputs = [...document.querySelectorAll<HTMLInputElement>('input[placeholder]')];
    let worst = -Infinity;
    for (const inp of inputs) {
      const st = getComputedStyle(inp);
      ctx.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
      const textW = Math.ceil(ctx.measureText(inp.placeholder).width);
      const innerW = Math.floor(
        inp.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight),
      );
      worst = Math.max(worst, textW - innerW);
    }
    return worst;
  });
  expect(maxPlaceholderClipPx).toBeLessThanOrEqual(0);
  const overflowPx = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflowPx).toBeLessThanOrEqual(0);
});

test('RETEST-ISS-02 regressions: Day-view same-week day stepping auto-scrolls to evening lessons and 16h late-night timeline renders 14-char student names with zero clipping', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const monMorning = {
    id: '00000000-0000-4000-8000-000000009751',
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    starts_at: '2026-12-07T02:00:00.000Z', // 09:00 VN Mon
    ends_at: '2026-12-07T03:00:00.000Z',
    status: 'completed',
    meeting_url: 'https://meet.google.com/mon-day',
    course_title_snapshot: 'Tiếng Anh Giao Tiếp 1–1',
    version: 1,
  };
  const tueEvening = {
    id: '00000000-0000-4000-8000-000000009752',
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    starts_at: '2026-12-08T13:00:00.000Z', // 20:00 VN Tue
    ends_at: '2026-12-08T14:00:00.000Z',
    status: 'scheduled',
    meeting_url: 'https://meet.google.com/tue-day',
    course_title_snapshot: 'Tiếng Anh Giao Tiếp 1–1',
    version: 1,
  };
  const thuLateNight = {
    id: '00000000-0000-4000-8000-000000009753',
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    starts_at: '2026-12-10T14:21:00.000Z', // 21:21–22:21 VN Thu -> 16h axis (07:00–23:00)
    ends_at: '2026-12-10T15:21:00.000Z',
    status: 'scheduled',
    meeting_url: 'https://meet.google.com/late-night',
    course_title_snapshot: 'Tiếng Anh Giao Tiếp 1–1',
    version: 1,
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path === '/realtime/stream') {
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: 'retry: 60000\n: ok\n\n',
      });
    }
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'retest-csrf-2' } });
    if (path === '/auth/me') return route.fulfill({ json: teacherUser });
    if (path === `/students/${studentId}`) {
      return route.fulfill({
        json: {
          id: studentId,
          display_name: 'Nguyễn Gia Bảo',
          email: studentUser.email,
          timezone: 'Asia/Ho_Chi_Minh',
        },
      });
    }
    if (path === '/enrollments') {
      return route.fulfill({
        json: {
          items: [{ ...enrollment, student_display_name: 'Nguyễn Gia Bảo' }],
          next_cursor: null,
        },
      });
    }
    if (path === '/lessons') {
      return route.fulfill({
        json: { items: [monMorning, tueEvening, thuLateNight], next_cursor: null },
      });
    }
    if (path === '/teacher/teaching-summary') {
      return route.fulfill({
        json: { month: '2026-12', completed_lessons: 1, taught_hours: 1 },
      });
    }
    return route.fulfill({
      json: { items: [], next_cursor: null, unread_count: 0, unread_total: 0 },
    });
  });

  // 1. Day view: Monday (09:00) -> click "Ngày sau" to Tuesday (20:00) within same week -> auto-scrolls to show 20:00 block
  await page.goto('/teacher?xem=day&ngay=2026-12-07');
  const gridScroll = page.locator('.schedule-grid-scroll');
  await expect(gridScroll).toBeVisible();
  await expect(page.locator('.schedule-block')).toHaveCount(1);
  await page.getByRole('button', { name: 'Ngày sau', exact: true }).click();
  await expect(page).toHaveURL(/ngay=2026-12-08/);
  await expect.poll(async () => gridScroll.evaluate((el) => el.scrollLeft)).toBeGreaterThan(200);
  const tueBlockVisible = await page.evaluate(() => {
    const sc = document.querySelector('.schedule-grid-scroll')?.getBoundingClientRect();
    const b = document.querySelector('.schedule-block')?.getBoundingClientRect();
    return Boolean(sc && b && b.left >= sc.left + 180 && b.right <= sc.right + 2);
  });
  expect(tueBlockVisible).toBe(true);

  // 2. Week view with late-night 21:21–22:21 lesson (16h window 07:00–23:00): <= 1520px width & 0px student name clipping
  await page.goto('/teacher?ngay=2026-12-10');
  const lateBlock = page.locator('.schedule-block').last();
  await expect(lateBlock).toBeVisible();
  const lateMetrics = await page.evaluate(() => {
    const tl = document.querySelector('.schedule-timeline');
    const block = document.querySelectorAll('.schedule-block')[2];
    const copy = block?.querySelector('.schedule-block-copy');
    return {
      timelineWidth: tl ? Math.round(tl.getBoundingClientRect().width) : 9999,
      copyOverflowPx: copy ? copy.scrollWidth - copy.clientWidth : 999,
      blockOverflowY: block ? block.scrollHeight - block.clientHeight : 999,
    };
  });
  expect(lateMetrics.timelineWidth).toBeLessThanOrEqual(1520);
  expect(lateMetrics.copyOverflowPx).toBeLessThanOrEqual(0);
  expect(lateMetrics.blockOverflowY).toBeLessThanOrEqual(0);
});
