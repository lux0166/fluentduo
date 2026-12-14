import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import type { Assignment, Enrollment, Lesson, User } from '../src/api';
import type {
  ClassroomWhiteboardStroke,
  ClassroomWhiteboardText,
} from '../src/classroom-booking-api';

const FORBIDDEN_CLASSROOM_JARGON = /\b(WebRTC|P2P|DataChannel|SSE|FSRS|PCE|JSON|LiveKit|Daily)\b/i;

test('Google Meet lobby -> full-viewport live stage -> interactive whiteboard -> post-lesson archive -> responsive overflow & anti-slop', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const tracks: MediaStreamTrack[] = [];
    function makeVideoTrack(): MediaStreamTrack {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 48;
      const ctx = canvas.getContext('2d');
      ctx?.fillRect(0, 0, 64, 48);
      const stream = canvas.captureStream(1);
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error('Unable to create synthetic video track');
      tracks.push(track);
      return track;
    }
    function makeAudioTrack(): MediaStreamTrack {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const dest = ctx.createMediaStreamDestination();
      const osc = ctx.createOscillator();
      osc.connect(dest);
      osc.start();
      const track = dest.stream.getAudioTracks()[0];
      if (!track) throw new Error('Unable to create synthetic audio track');
      tracks.push(track);
      return track;
    }
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async (constraints: MediaStreamConstraints) => {
          const list: MediaStreamTrack[] = [];
          if (constraints?.video) list.push(makeVideoTrack());
          if (constraints?.audio) list.push(makeAudioTrack());
          return new MediaStream(list);
        },
      },
    });
  });

  const createdAt = '2026-10-01T00:00:00Z';
  const studentId = '00000000-0000-4000-8000-000000007101';
  const teacherId = '00000000-0000-4000-8000-000000007102';
  const enrollmentId = '00000000-0000-4000-8000-000000007103';
  const lessonId = '00000000-0000-4000-8000-000000007104';

  const now = new Date();
  const startsAt = new Date(now.getTime() - 10 * 60_000).toISOString();
  const endsAt = new Date(now.getTime() + 50 * 60_000).toISOString();

  const teacherUser: User = {
    id: teacherId,
    display_name: 'Trần Minh Lan',
    email: 'lan@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: createdAt,
  };
  const studentUser: User = {
    id: studentId,
    display_name: 'Nguyễn Thu Hà',
    email: 'ha@example.invalid',
    status: 'active',
    roles: ['student'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: createdAt,
  };
  const enrollment: Enrollment = {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
    course_id: '00000000-0000-4000-8000-000000007105',
    course_title_snapshot: 'Giao tiếp IELTS 1–1',
    package_units_snapshot: 12,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    status: 'active',
    version: 1,
    created_at: createdAt,
  };
  const lesson: Lesson = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    availability_id: '00000000-0000-4000-8000-000000007106',
    starts_at: startsAt,
    ends_at: endsAt,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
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

  let currentUser: User = teacherUser;
  let tokenCalls = 0;
  const presenceActions: string[] = [];
  let wbVersion = 0;
  let wbStrokes: ClassroomWhiteboardStroke[] = [];
  let wbTexts: ClassroomWhiteboardText[] = [];
  let wbPutCalls = 0;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = req.method();

    if (path === '/auth/me') return route.fulfill({ json: currentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/chat/unread-count')
      return route.fulfill({ json: { unread_chat_count: 0, unread_threads_count: 0 } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    if (path === '/enrollments/' + enrollmentId) return route.fulfill({ json: enrollment });
    if (path === '/enrollments/' + enrollmentId + '/credit-ledger') {
      return route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 8, reserved: 1, consumed: 2 } },
      });
    }
    if (path === '/teachers')
      return route.fulfill({ json: { items: [teacherUser], next_cursor: null } });
    if (path === '/students/' + studentId) return route.fulfill({ json: studentUser });
    if (path === '/lessons') return route.fulfill({ json: { items: [lesson], next_cursor: null } });
    if (path === '/lessons/' + lessonId) return route.fulfill({ json: lesson });
    if (path === '/lessons/' + lessonId + '/classroom/token' && method === 'POST') {
      tokenCalls += 1;
      return route.fulfill({
        json: {
          mode: 'webrtc_p2p',
          provider: 'webrtc_p2p',
          session_id: '00000000-0000-4000-8000-000000007199',
          room_id: `lesson:${lessonId}`,
          participant_role: currentUser.roles.includes('teacher') ? 'teacher' : 'student',
          peer_connected: false,
          room_url: null,
          token: null,
          ice_servers: [],
          expires_at: endsAt,
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/classroom/presence' && method === 'POST') {
      const body = req.postDataJSON() as { action?: string };
      if (body.action) presenceActions.push(body.action);
      return route.fulfill({
        json: { ok: true, peer_connected: false, occurred_at: new Date().toISOString() },
      });
    }
    if (path === '/lessons/' + lessonId + '/classroom/whiteboard' && method === 'GET') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          strokes: wbStrokes,
          texts: wbTexts,
          version: wbVersion,
          updated_by: wbVersion > 0 ? teacherId : null,
          updated_at: wbVersion > 0 ? new Date().toISOString() : null,
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/classroom/whiteboard' && method === 'PUT') {
      const body = req.postDataJSON() as {
        strokes: ClassroomWhiteboardStroke[];
        texts: ClassroomWhiteboardText[];
        version: number;
      };
      wbPutCalls += 1;
      wbStrokes = body.strokes;
      wbTexts = body.texts;
      wbVersion = body.version + 1;
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          strokes: wbStrokes,
          texts: wbTexts,
          version: wbVersion,
          updated_by: currentUser.id,
          updated_at: new Date().toISOString(),
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/classroom/scratchpad') {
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
    if (path === '/lessons/' + lessonId + '/attendance-log') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          session: {
            provider: 'webrtc_p2p',
            room_name: `fd-lesson-${lessonId}`,
            recording_status: 'none',
            duration_seconds: 0,
          },
          summary: {
            student: { first_joined_at: null, last_left_at: null, total_present_seconds: 0 },
            teacher: { first_joined_at: null, last_left_at: null, total_present_seconds: 0 },
          },
          events: [],
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/recording') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          provider: 'webrtc_p2p',
          recording_status: 'none',
          duration_seconds: null,
          stream_url: null,
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/agenda') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          focus_prompt: 'Luyện thì hiện tại hoàn thành',
          warmup_tasks: '',
          student_questions: '',
          can_edit_focus: true,
          can_edit_questions: false,
          version: 1,
          updated_at: startsAt,
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/learning-goals') {
      return route.fulfill({
        json: { items: [], available_items: [], can_edit: false, source: null },
      });
    }
    if (path === '/lessons/' + lessonId + '/attachments') {
      return route.fulfill({ json: { items: [], max_attachments: 5, storage_enabled: false } });
    }
    if (path === '/lessons/' + lessonId + '/feedback') {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Pre-Join Lobby renders standalone (zero dashboard sidebar/header), zero token/presence before Join
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/teacher/lop-hoc/${lessonId}`);
  const lobby = page.getByTestId('classroom-lobby');
  await expect(lobby).toBeVisible();
  await expect(page.locator('.teacher-sidebar')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toHaveCount(0);
  expect(tokenCalls).toBe(0);
  expect(presenceActions).toEqual([]);

  // Check zero forbidden slop/jargon in lobby
  await expect(lobby).not.toContainText(FORBIDDEN_CLASSROOM_JARGON);

  // Check 390px and 320px mobile Lobby: camera-off avatar/name never collides behind bottom preview buttons
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const identityBox = await lobby.getByTestId('lobby-camera-off-identity').boundingBox();
    const controlsBox = await lobby.getByTestId('lobby-preview-controls').boundingBox();
    expect(identityBox && controlsBox).toBeTruthy();
    if (identityBox && controlsBox) {
      const statusTextBox = await lobby.getByText('Camera đang tắt', { exact: true }).boundingBox();
      expect(statusTextBox).toBeTruthy();
      if (statusTextBox) {
        expect(
          statusTextBox.y + statusTextBox.height,
          `Lobby status text sits above controls at ${width}px`,
        ).toBeLessThanOrEqual(controlsBox.y);
      }
    }
    const lobbyMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(lobbyMobileOverflow, `Lobby has no horizontal overflow at ${width}px`).toBe(true);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  const lobbyDesktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(lobbyDesktopOverflow, 'Lobby has no horizontal overflow at 1440px').toBe(true);

  // Theme toggle works directly in standalone Lobby
  const lobbyThemeBtn = page.getByTestId('classroom-theme-toggle');
  await expect(lobbyThemeBtn).toBeVisible();
  await expect(lobby).toHaveAttribute('data-theme', 'light');
  await lobbyThemeBtn.click();
  await expect(lobby).toHaveAttribute('data-theme', 'dark');
  await expect(lobby).toHaveClass(/\bdark\b/);
  await lobbyThemeBtn.click();
  await expect(lobby).toHaveAttribute('data-theme', 'light');

  // Preview mic & camera toggles work in lobby
  await lobby.getByRole('button', { name: 'Micro đang bật', exact: true }).click();
  await expect(lobby.getByRole('button', { name: 'Đã tắt micro', exact: true })).toBeVisible();
  await lobby.getByRole('button', { name: 'Bật camera', exact: true }).click();
  await expect(lobby.getByRole('button', { name: 'Tắt camera', exact: true })).toBeVisible();

  // 2. Click "Tham gia ngay" -> Full-Viewport Live Stage + Floating Dock (drawer closed by default)
  await page.getByTestId('classroom-join-btn').click();
  const liveStage = page.getByTestId('classroom-live-stage');
  await expect(liveStage).toBeVisible();
  await expect(page.getByTestId('classroom-floating-dock')).toBeVisible();
  await expect(page.getByTestId('classroom-sidebar')).toHaveCount(0);
  await expect.poll(() => tokenCalls).toBe(1);
  await expect.poll(() => presenceActions.includes('join')).toBe(true);
  await expect(liveStage).not.toContainText(FORBIDDEN_CLASSROOM_JARGON);

  // Transferred lobby media preferences preserved (mic off, camera on)
  await expect(
    page.getByTestId('classroom-floating-dock').getByRole('button', { name: 'Đã tắt micro' }),
  ).toBeVisible();
  await expect(
    page.getByTestId('classroom-floating-dock').getByRole('button', { name: 'Tắt camera' }),
  ).toBeVisible();

  // 3. Open interactive full-stage Whiteboard, draw a stroke + add text, verify debounced PUT save
  await page.getByTestId('dock-whiteboard-btn').click();
  const whiteboard = page.getByTestId('classroom-whiteboard');
  await expect(whiteboard).toBeVisible();
  await expect(whiteboard).not.toContainText(FORBIDDEN_CLASSROOM_JARGON);

  // Floating PiP shows remote name pill when expanded, and collapses cleanly so video never obstructs whiteboard
  await expect(page.getByTestId('classroom-remote-pip-name')).toContainText(
    studentUser.display_name,
  );
  await page.getByTestId('classroom-pip-toggle').click();
  await expect(page.getByTestId('classroom-pip-toggle')).toHaveAttribute('aria-expanded', 'false');

  // Theme toggle works in Live Stage (adds .dark class and data-theme="dark")
  await page.getByTestId('classroom-theme-toggle').click();
  await expect(liveStage).toHaveAttribute('data-theme', 'dark');
  await expect(liveStage).toHaveClass(/\bdark\b/);
  await page.getByTestId('classroom-theme-toggle').click();
  await expect(liveStage).toHaveAttribute('data-theme', 'light');

  const canvas = page.getByTestId('classroom-whiteboard-canvas');
  const box = await canvas.boundingBox();
  expect(box && box.width > 300 && box.height > 200).toBe(true);
  if (!box) throw new Error('Whiteboard canvas bounding box missing');

  // Draw a pen stroke
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.45, { steps: 6 });
  await page.mouse.up();

  // Add text item via Text tool
  await page.getByTestId('wb-tool-text').click();
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.35);
  const textInput = page.getByTestId('wb-text-input');
  await expect(textInput).toBeVisible();
  await textInput.fill('Present Perfect');
  await page.getByTestId('wb-text-commit').click();

  // Wait for debounced PUT /classroom/whiteboard to persist both stroke and text
  await expect.poll(() => wbPutCalls).toBeGreaterThanOrEqual(1);
  await expect.poll(() => wbStrokes.length).toBeGreaterThanOrEqual(1);
  await expect.poll(() => wbTexts.some((item) => item.text === 'Present Perfect')).toBe(true);

  // Check zero horizontal overflow at 1440px and 390px + anchored Leave button & auto-collapsed mobile PiP
  // First re-expand PiP on desktop so we genuinely prove switching to Whiteboard on < 768px auto-collapses it
  await page.getByTestId('classroom-pip-toggle').click();
  await expect(page.getByTestId('classroom-pip-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  // Toggle Video -> Whiteboard on mobile (< 768px) -> PiP auto-collapses to keep canvas unobstructed
  await page.getByTestId('dock-whiteboard-btn').click();
  await page.getByTestId('dock-whiteboard-btn').click();
  await expect(page.getByTestId('classroom-pip-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('classroom-pip-toggle')).toContainText('Hiện video');

  const mobileLeaveBox = await page.getByTestId('dock-leave-btn').boundingBox();
  expect(mobileLeaveBox).toBeTruthy();
  if (mobileLeaveBox) {
    expect(mobileLeaveBox.x).toBeGreaterThanOrEqual(0);
    expect(mobileLeaveBox.x + mobileLeaveBox.width).toBeLessThanOrEqual(390);
    expect(mobileLeaveBox.height).toBeGreaterThanOrEqual(44);
  }
  // Mobile 390px top bar keeps semantic h1 for a11y (sr-only) instead of a crushed 1-char sliver next to timer
  const liveTitle = page.getByTestId('classroom-live-title');
  await expect(liveTitle).toHaveCount(1);
  const mobileTitleBox = await liveTitle.boundingBox();
  expect(mobileTitleBox && mobileTitleBox.width <= 2).toBe(true);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const ok = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(ok, `Live Whiteboard has no horizontal overflow at ${width}px`).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const desktopTitleBox = await liveTitle.boundingBox();
  expect(desktopTitleBox && desktopTitleBox.width > 80).toBe(true);

  // 4. Saved whiteboard renders on post-lesson archive for BOTH Teacher and Student
  await page.goto(`/teacher/buoi-hoc/${lessonId}`);
  const teacherArchive = page.getByTestId('lesson-whiteboard-archive');
  await expect(teacherArchive).toBeVisible();
  await expect(teacherArchive).toContainText('Bảng trắng trong buổi học');
  await expect(teacherArchive).toContainText('Present Perfect');

  currentUser = studentUser;
  await page.goto(`/student/lich-hoc/${lessonId}?ho-so=${enrollmentId}`);
  const studentArchive = page.getByTestId('lesson-whiteboard-archive');
  await expect(studentArchive).toBeVisible();
  await expect(studentArchive).toContainText('Bảng trắng trong buổi học');
  await expect(studentArchive).toContainText('Present Perfect');
});

test('Live SSE classroom.assignment and classroom.notes sync in real time between Teacher and Student without reload', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Expected Playwright baseURL');
  const upstream = new URL(baseURL);

  const createdAt = '2026-10-01T00:00:00Z';
  const studentId = '00000000-0000-4000-8000-000000007201';
  const teacherId = '00000000-0000-4000-8000-000000007202';
  const enrollmentId = '00000000-0000-4000-8000-000000007203';
  const lessonId = '00000000-0000-4000-8000-000000007204';
  const createdAssignmentId = '00000000-0000-4000-8000-000000007250';

  const now = new Date();
  const startsAt = new Date(now.getTime() - 10 * 60_000).toISOString();
  const endsAt = new Date(now.getTime() + 50 * 60_000).toISOString();

  const teacherUser: User = {
    id: teacherId,
    display_name: 'Trần Minh Lan',
    email: 'lan@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: createdAt,
  };
  const studentUser: User = {
    id: studentId,
    display_name: 'Nguyễn Thu Hà',
    email: 'ha@example.invalid',
    status: 'active',
    roles: ['student'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: createdAt,
  };
  const enrollment: Enrollment = {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
    course_id: '00000000-0000-4000-8000-000000007205',
    course_title_snapshot: 'IELTS Writing 1–1',
    package_units_snapshot: 12,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    status: 'active',
    version: 1,
    created_at: createdAt,
  };
  const lesson: Lesson = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    availability_id: '00000000-0000-4000-8000-000000007206',
    starts_at: startsAt,
    ends_at: endsAt,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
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

  let activeAssignments: Assignment[] = [];
  let submittedAnswer = '';
  let savedNote: {
    lesson_id: string;
    summary: string;
    strengths: string;
    improvements: string;
    error_items: [];
    takeaways: [];
    version: number;
    updated_at: string;
  } | null = null;

  const openSseStreams = new Set<http.ServerResponse>();
  function broadcastSse(eventName: string, payload: Record<string, unknown>) {
    const chunk = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const stream of openSseStreams) {
      if (!stream.writableEnded) stream.write(chunk);
    }
  }

  let currentRole: 'teacher' | 'student' = 'teacher';

  const proxyServer = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const p = reqUrl.pathname;
    const method = req.method ?? 'GET';

    if (p.startsWith('/api/v1/')) {
      const apiPath = p.slice('/api/v1'.length);
      if (apiPath === '/realtime/stream') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(': connected\n\n');
        openSseStreams.add(res);
        req.on('close', () => openSseStreams.delete(res));
        return;
      }

      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        const jsonBody = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
        const sendJson = (status: number, data: unknown) => {
          res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(data));
        };

        const cookieHeader = req.headers.cookie ?? '';
        const userForReq = cookieHeader.includes('fd_role=student')
          ? studentUser
          : cookieHeader.includes('fd_role=teacher')
            ? teacherUser
            : currentRole === 'student'
              ? studentUser
              : teacherUser;

        if (apiPath === '/auth/me') return sendJson(200, userForReq);
        if (apiPath === '/auth/csrf') return sendJson(200, { csrf_token: 'sse-csrf' });
        if (apiPath === '/notifications')
          return sendJson(200, { items: [], next_cursor: null, unread_count: 0 });
        if (apiPath === '/enrollments')
          return sendJson(200, { items: [enrollment], next_cursor: null });
        if (apiPath === `/enrollments/${enrollmentId}`) return sendJson(200, enrollment);
        if (apiPath === `/lessons/${lessonId}`) return sendJson(200, lesson);
        if (apiPath === `/lessons/${lessonId}/classroom/token` && method === 'POST') {
          return sendJson(200, {
            mode: 'webrtc_p2p',
            provider: 'webrtc_p2p',
            session_id: '00000000-0000-4000-8000-000000007299',
            room_id: `lesson:${lessonId}`,
            participant_role: userForReq.roles.includes('teacher') ? 'teacher' : 'student',
            peer_connected: true,
            room_url: null,
            token: null,
            ice_servers: [],
            expires_at: endsAt,
          });
        }
        if (apiPath === `/lessons/${lessonId}/classroom/presence` && method === 'POST') {
          return sendJson(200, {
            ok: true,
            peer_connected: true,
            occurred_at: new Date().toISOString(),
          });
        }
        if (apiPath === `/lessons/${lessonId}/attendance-log`) {
          return sendJson(200, {
            lesson_id: lessonId,
            session: {
              provider: 'webrtc_p2p',
              room_name: `fd-lesson-${lessonId}`,
              recording_status: 'none',
              duration_seconds: 0,
            },
            summary: {
              student: { first_joined_at: null, last_left_at: null, total_present_seconds: 0 },
              teacher: { first_joined_at: null, last_left_at: null, total_present_seconds: 0 },
            },
            events: [],
          });
        }
        if (apiPath === `/lessons/${lessonId}/notes` && method === 'GET') {
          if (!savedNote) return sendJson(404, { code: 'NOT_FOUND' });
          return sendJson(200, savedNote);
        }
        if (apiPath === '/assignments' && method === 'GET') {
          return sendJson(200, { items: activeAssignments, next_cursor: null });
        }
        if (apiPath === '/assignments' && method === 'POST') {
          const created: Assignment = {
            id: createdAssignmentId,
            enrollment_id: enrollmentId,
            teacher_id: teacherId,
            lesson_id: lessonId,
            focus_skill: 'writing',
            title: String(jsonBody.title ?? 'Bài tập tại lớp'),
            instructions: String(jsonBody.instructions ?? ''),
            submission_state: 'not_submitted',
            action_due_at: String(jsonBody.due_at ?? endsAt),
            due_at: String(jsonBody.due_at ?? endsAt),
            version: 1,
            created_at: new Date().toISOString(),
          };
          activeAssignments = [created, ...activeAssignments];
          broadcastSse('classroom.assignment', {
            lesson_id: lessonId,
            enrollment_id: enrollmentId,
            assignment_id: created.id,
            title: created.title,
          });
          return sendJson(201, created);
        }
        if (apiPath === `/assignments/${createdAssignmentId}/submission` && method === 'POST') {
          submittedAnswer = String(jsonBody.answer_text ?? '');
          activeAssignments = activeAssignments.map((item) =>
            item.id === createdAssignmentId ? { ...item, submission_state: 'submitted' } : item,
          );
          return sendJson(201, {
            id: '00000000-0000-4000-8000-000000007251',
            assignment_id: createdAssignmentId,
            student_id: studentId,
            answer_text: submittedAnswer,
            answer_url: null,
            score: null,
            feedback: null,
            submitted_at: new Date().toISOString(),
            reviewed_at: null,
            version: 1,
          });
        }
        return sendJson(200, { items: [], next_cursor: null });
      });
      return;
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
  const { port } = proxyServer.address() as AddressInfo;
  const proxyOrigin = `http://127.0.0.1:${port}`;

  const teacherCtx = await browser.newContext();
  const studentCtx = await browser.newContext();
  await teacherCtx.addCookies([{ name: 'fd_role', value: 'teacher', url: proxyOrigin }]);
  await studentCtx.addCookies([{ name: 'fd_role', value: 'student', url: proxyOrigin }]);

  const teacherPage = await teacherCtx.newPage();
  const studentPage = await studentCtx.newPage();

  try {
    // Both join live room via Lobby
    currentRole = 'student';
    await studentPage.setViewportSize({ width: 1440, height: 900 });
    await studentPage.goto(`${proxyOrigin}/student/lop-hoc/${lessonId}?ho-so=${enrollmentId}`);
    await studentPage.getByTestId('classroom-join-btn').click();
    await expect(studentPage.getByTestId('classroom-live-stage')).toBeVisible();

    currentRole = 'teacher';
    await teacherPage.setViewportSize({ width: 1440, height: 900 });
    await teacherPage.goto(`${proxyOrigin}/teacher/lop-hoc/${lessonId}`);
    await teacherPage.getByTestId('classroom-join-btn').click();
    await expect(teacherPage.getByTestId('classroom-live-stage')).toBeVisible();
    await expect.poll(() => openSseStreams.size).toBeGreaterThanOrEqual(2);

    // 1. Teacher opens Bài tập drawer & creates an assignment via AssignForm
    await teacherPage.getByTestId('dock-assignments-btn').click();
    await expect(teacherPage.getByTestId('classroom-assignments-panel')).toBeVisible();
    await teacherPage.getByTestId('classroom-assign-btn').click();
    const dialog = teacherPage.getByRole('dialog', { name: 'Giao bài tập', exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Tên bài tập', { exact: true }).fill('Viết 5 câu về công việc');
    await dialog
      .getByLabel('Yêu cầu', { exact: true })
      .fill('Dùng ít nhất 3 cụm từ vừa học trên bảng trắng.');
    await dialog.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    await expect(teacherPage.getByText('Viết 5 câu về công việc')).toBeVisible();

    // 2. Student receives SSE classroom.assignment live -> dock badge appears -> quick submit works
    await expect(studentPage.getByTestId('dock-assignments-badge')).toBeVisible();
    await studentPage.getByTestId('dock-assignments-btn').click();
    await expect(studentPage.getByText('Viết 5 câu về công việc')).toBeVisible();

    await studentPage.getByTestId(`quick-submit-toggle-${createdAssignmentId}`).click();
    await studentPage
      .getByTestId(`quick-submit-textarea-${createdAssignmentId}`)
      .fill('I have worked on this project since Monday.');
    await studentPage.getByTestId(`quick-submit-btn-${createdAssignmentId}`).click();
    await expect.poll(() => submittedAnswer).toBe('I have worked on this project since Monday.');

    // 3. Student opens Nhận xét tab (currently empty), then receives SSE classroom.notes live without reload
    await studentPage.getByTestId('dock-tools-btn').click();
    await studentPage.getByRole('tab', { name: 'Nhận xét', exact: true }).click();
    await expect(
      studentPage.getByText('Giáo viên chưa ghi nhận xét cho buổi học này.'),
    ).toBeVisible();

    savedNote = {
      lesson_id: lessonId,
      summary: 'Học viên nắm chắc cấu trúc câu điều kiện.',
      strengths: 'Phát âm rõ ràng',
      improvements: 'Luyện thêm nối âm',
      error_items: [],
      takeaways: [],
      version: 1,
      updated_at: new Date().toISOString(),
    };
    broadcastSse('classroom.notes', {
      lesson_id: lessonId,
      has_notes: true,
      updated_at: savedNote.updated_at,
    });

    await expect(studentPage.getByText('Học viên nắm chắc cấu trúc câu điều kiện.')).toBeVisible();
    await expect(studentPage.getByTestId('classroom-live-stage')).not.toContainText(
      FORBIDDEN_CLASSROOM_JARGON,
    );
  } finally {
    for (const s of openSseStreams) s.end();
    await teacherCtx.close();
    await studentCtx.close();
    await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
  }
});
