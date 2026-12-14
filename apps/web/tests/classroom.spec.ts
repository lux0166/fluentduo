import { expect, test } from '@playwright/test';
import type { Enrollment, Lesson, User } from '../src/api';

test('student and teacher can enter embedded 1-1 classroom split-view and replay recorded lesson video', async ({
  page,
}) => {
  const createdAt = '2026-10-01T00:00:00Z';
  const studentId = '00000000-0000-4000-8000-000000000901';
  const teacherId = '00000000-0000-4000-8000-000000000902';
  const enrollmentId = '00000000-0000-4000-8000-000000000903';
  const lessonId = '00000000-0000-4000-8000-000000000904';
  const threadId = '00000000-0000-4000-8000-000000000905';

  const now = new Date();
  const startsAt = new Date(now.getTime() - 5 * 60_000).toISOString();
  const endsAt = new Date(now.getTime() + 55 * 60_000).toISOString();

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

  const enrollment: Enrollment = {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
    course_id: '00000000-0000-4000-8000-000000000906',
    course_title_snapshot: 'IELTS Speaking 1–1',
    package_units_snapshot: 12,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: createdAt,
  };

  const lesson: Lesson = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    availability_id: '00000000-0000-4000-8000-000000000907',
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
    has_notes: true,
    has_feedback: false,
  };

  let currentUser: User = studentUser;
  const chatMessages = [
    {
      id: '00000000-0000-4000-8000-000000000910',
      thread_id: threadId,
      sender_id: teacherId,
      sender_role: 'teacher',
      sender_name: teacherUser.display_name,
      body: 'Chào em, mình bắt đầu nhé!',
      attachment_id: null,
      created_at: startsAt,
    },
  ];

  await page.context().route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = route.request().method();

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
    if (path === '/enrollments/' + enrollmentId + '/learning-plans') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/teachers')
      return route.fulfill({ json: { items: [teacherUser], next_cursor: null } });
    if (path === '/students/' + studentId) return route.fulfill({ json: studentUser });
    if (path === '/scheduling/limits') {
      return route.fulfill({
        json: { min_availability_ms: 3_600_000, max_range_ms: 2_592_000_000 },
      });
    }
    if (path === '/lessons') return route.fulfill({ json: { items: [lesson], next_cursor: null } });
    if (path === '/lessons/' + lessonId) {
      return route.fulfill({
        json: {
          ...lesson,
          actions: {
            cancellation: null,
            can_reschedule: false,
            reschedule_block: null,
            reschedule_limit: 2,
            reschedule_notice_hours: 12,
            reschedule_teacher_id: null,
            can_edit_meeting: false,
            reason_max_length: 500,
            earliest_slot: startsAt,
            latest_slot: endsAt,
          },
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/agenda') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          focus_prompt: 'Part 2 Cue Card: Describe a memorable trip',
          warmup_tasks: 'Brainstorm 5 collocations',
          student_questions: 'How to structure conclusion?',
          can_edit_focus: currentUser.id === teacherId,
          can_edit_questions: currentUser.id === studentId,
          version: 1,
          updated_at: startsAt,
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/notes') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          summary: 'Luyện tập Speaking Part 2 về du lịch.',
          strengths: 'Phát âm rõ ràng',
          improvements: 'Mở rộng từ vựng mô tả cảm xúc',
          error_items: [],
          takeaways: [],
          version: 1,
          updated_at: startsAt,
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/vocab-cards') {
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000911',
              prompt_front: 'off the beaten track',
              answer_back: 'ở nơi ít người biết đến',
              example_sentence: 'We found a quiet village off the beaten track.',
              skill: 'speaking',
              category: 'vocabulary',
              leitner_box: 1,
            },
          ],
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
    if (path === '/lessons/' + lessonId + '/classroom/token' && method === 'POST') {
      return route.fulfill({
        json: {
          mode: 'webrtc_p2p',
          provider: 'webrtc_p2p',
          session_id: '00000000-0000-4000-8000-000000000991',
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
      return route.fulfill({ json: { ok: true, peer_connected: false } });
    }
    if (path === '/lessons/' + lessonId + '/classroom/scratchpad' && method === 'GET') {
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
    if (path === '/lessons/' + lessonId + '/classroom/whiteboard' && method === 'GET') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          strokes: [],
          texts: [],
          version: 0,
          updated_by: null,
          updated_at: null,
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/recording') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          provider: 'livekit',
          recording_status: 'ready',
          duration_seconds: 2700,
          stream_url: `/api/v1/lessons/${lessonId}/recording/content`,
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/attendance-log') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          session: {
            provider: 'livekit',
            room_name: `fd-lesson-${lessonId}`,
            recording_status: 'ready',
            duration_seconds: 2700,
          },
          summary: {
            student: {
              first_joined_at: startsAt,
              last_left_at: endsAt,
              total_present_seconds: 2700,
            },
            teacher: {
              first_joined_at: startsAt,
              last_left_at: endsAt,
              total_present_seconds: 2700,
            },
          },
          events: [],
        },
      });
    }
    if (path === '/chat/threads') {
      return route.fulfill({
        json: {
          items: [
            {
              id: threadId,
              enrollment_id: enrollmentId,
              student_id: studentId,
              teacher_id: teacherId,
              student_name: studentUser.display_name,
              teacher_name: teacherUser.display_name,
              course_title: enrollment.course_title_snapshot,
              unread_count: 0,
              last_message_at: startsAt,
              last_message_preview: chatMessages[0]?.body ?? '',
              created_at: startsAt,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/chat/threads/' + threadId + '/messages' && method === 'GET') {
      return route.fulfill({ json: { items: chatMessages, next_cursor: null } });
    }
    if (path === '/chat/threads/' + threadId + '/messages' && method === 'POST') {
      const body = route.request().postDataJSON() as { body: string };
      const msg = {
        id: '00000000-0000-4000-8000-000000000912',
        thread_id: threadId,
        sender_id: currentUser.id,
        sender_role: currentUser.roles[0] ?? 'student',
        sender_name: currentUser.display_name,
        body: body.body,
        attachment_id: null,
        created_at: new Date().toISOString(),
      };
      chatMessages.push(msg);
      return route.fulfill({ status: 201, json: msg });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Student lesson detail shows "Vào lớp học trực tiếp" CTA (opens in new tab) and recording player
  await page.goto(`/student/lich-hoc/${lessonId}?ho-so=${enrollmentId}`);
  const joinCta = page.getByRole('link', { name: /Vào lớp học trực tiếp/i });
  await expect(joinCta).toBeVisible();
  await expect(joinCta).toHaveAttribute('target', '_blank');
  await expect(joinCta).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.getByTestId('lesson-recording-player')).toBeVisible();

  // 2. Clicking CTA opens standalone classroom in a new tab -> Pre-Join Lobby -> Join Live Stage
  const [roomPage] = await Promise.all([page.context().waitForEvent('page'), joinCta.click()]);
  await expect(roomPage).toHaveURL(new RegExp(`/student/lop-hoc/${lessonId}`));
  await expect(roomPage.getByTestId('classroom-lobby')).toBeVisible();
  await expect(roomPage.getByRole('navigation', { name: 'Điều hướng chính' })).toHaveCount(0);

  await roomPage.getByTestId('classroom-join-btn').click();
  await expect(roomPage.getByTestId('classroom-live-stage')).toBeVisible();
  await expect(roomPage.getByTestId('classroom-video-stage')).toBeVisible();
  await expect(roomPage.getByTestId('classroom-floating-dock')).toBeVisible();
  await expect(roomPage.getByTestId('classroom-sidebar')).toHaveCount(0);

  // No raw room_url or technical provider tags leak to learners
  await expect(roomPage.getByText('wss://livekit.sandbox.fluentduo.invalid')).toHaveCount(0);
  await expect(roomPage.getByText(/LiveKit|Daily|WebRTC|P2P|DataChannel/i)).toHaveCount(0);

  // Open Tools drawer via bottom dock -> accessible shadcn Tabs (>=44px) with Vietnamese labels
  await roomPage.getByTestId('dock-tools-btn').click();
  await expect(roomPage.getByTestId('classroom-sidebar')).toBeVisible();
  const agendaTab = roomPage.getByRole('tab', { name: 'Nội dung', exact: true });
  await expect(agendaTab).toBeVisible();
  await expect(agendaTab).toHaveAttribute('aria-selected', 'true');
  const agendaTabBox = await agendaTab.boundingBox();
  expect(agendaTabBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(roomPage.getByRole('tab', { name: 'Agenda', exact: true })).toHaveCount(0);

  // Switch Tools tabs: Nội dung -> Nhận xét -> Từ vựng, then switch to Chat drawer
  await expect(roomPage.getByText('Part 2 Cue Card: Describe a memorable trip')).toBeVisible();
  await roomPage.getByRole('tab', { name: 'Nhận xét', exact: true }).click();
  await expect(roomPage.getByText('Luyện tập Speaking Part 2 về du lịch.')).toBeVisible();
  await roomPage.getByRole('tab', { name: 'Từ vựng', exact: true }).click();
  await expect(roomPage.getByText('off the beaten track', { exact: true })).toBeVisible();
  await roomPage.getByTestId('dock-chat-btn').click();
  await expect(roomPage.getByText('Chào em, mình bắt đầu nhé!')).toBeVisible();
  await roomPage.close();

  // 3. Teacher route /teacher/lop-hoc/:id opens standalone lobby -> live stage with clean labels and accessible tabs
  currentUser = teacherUser;
  await page.goto(`/teacher/lop-hoc/${lessonId}`);
  await expect(page.getByTestId('classroom-lobby')).toBeVisible();
  await page.getByTestId('classroom-join-btn').click();
  await expect(page.getByTestId('classroom-live-stage')).toBeVisible();
  await expect(page.getByTestId('classroom-video-stage')).toBeVisible();
  await expect(page.getByTestId('classroom-floating-dock')).toBeVisible();
  await page.getByTestId('dock-tools-btn').click();
  await expect(page.getByTestId('classroom-sidebar')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Nội dung', exact: true })).toBeVisible();
  await expect(page.getByText('wss://livekit.sandbox.fluentduo.invalid')).toHaveCount(0);
  await expect(page.getByText(/LiveKit|Daily|WebRTC|P2P|DataChannel/i)).toHaveCount(0);
});

test('classroom mic toggle mutates live audio tracks, acquires audio when camera started muted, and stops all tracks on unmount', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const calls: Array<{ video: boolean; audio: boolean }> = [];
    const createdTracks: MediaStreamTrack[] = [];

    function makeVideoTrack(): MediaStreamTrack {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 48;
      const ctx = canvas.getContext('2d');
      ctx?.fillRect(0, 0, 64, 48);
      const stream = canvas.captureStream(1);
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error('Unable to create synthetic video track');
      createdTracks.push(track);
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
      createdTracks.push(track);
      return track;
    }

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async (constraints: MediaStreamConstraints) => {
          const wantVideo = Boolean(constraints?.video);
          const wantAudio = Boolean(constraints?.audio);
          calls.push({ video: wantVideo, audio: wantAudio });
          const tracks: MediaStreamTrack[] = [];
          if (wantVideo) tracks.push(makeVideoTrack());
          if (wantAudio) tracks.push(makeAudioTrack());
          return new MediaStream(tracks);
        },
      },
    });

    (
      window as unknown as {
        __classroomMedia: { calls: typeof calls; tracks: typeof createdTracks };
      }
    ).__classroomMedia = {
      calls,
      tracks: createdTracks,
    };
  });

  const createdAt = '2026-10-01T00:00:00Z';
  const studentId = '00000000-0000-4000-8000-000000000921';
  const teacherId = '00000000-0000-4000-8000-000000000922';
  const enrollmentId = '00000000-0000-4000-8000-000000000923';
  const lessonId = '00000000-0000-4000-8000-000000000924';
  const now = new Date();
  const startsAt = new Date(now.getTime() - 5 * 60_000).toISOString();
  const endsAt = new Date(now.getTime() + 55 * 60_000).toISOString();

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

  const enrollment: Enrollment = {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: teacherId,
    course_id: '00000000-0000-4000-8000-000000000926',
    course_title_snapshot: 'IELTS Speaking 1–1',
    package_units_snapshot: 12,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: createdAt,
  };

  const lesson: Lesson = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    availability_id: '00000000-0000-4000-8000-000000000927',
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
    teacher_display_name: 'Trần Lan',
    student_display_name: studentUser.display_name,
    course_title_snapshot: enrollment.course_title_snapshot,
    has_notes: false,
    has_feedback: false,
  };

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = route.request().method();
    if (path === '/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'mock-csrf' } });
    if (path === '/enrollments')
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    if (path === '/lessons/' + lessonId) return route.fulfill({ json: lesson });
    if (path === '/lessons/' + lessonId + '/classroom/token' && method === 'POST') {
      return route.fulfill({
        json: {
          mode: 'webrtc_p2p',
          provider: 'webrtc_p2p',
          session_id: '00000000-0000-4000-8000-000000000992',
          room_id: `lesson:${lessonId}`,
          participant_role: 'student',
          peer_connected: false,
          room_url: null,
          token: null,
          ice_servers: [],
          expires_at: endsAt,
        },
      });
    }
    if (path === '/lessons/' + lessonId + '/classroom/presence' && method === 'POST') {
      return route.fulfill({ json: { ok: true, peer_connected: false } });
    }
    if (path === '/lessons/' + lessonId + '/classroom/scratchpad' && method === 'GET') {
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
    if (path === '/lessons/' + lessonId + '/classroom/whiteboard' && method === 'GET') {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          strokes: [],
          texts: [],
          version: 0,
          updated_by: null,
          updated_at: null,
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.goto(`/student/lop-hoc/${lessonId}?ho-so=${enrollmentId}`);
  await expect(page.getByTestId('classroom-lobby')).toBeVisible();
  await page.getByTestId('classroom-join-btn').click();
  await expect(page.getByTestId('classroom-video-stage')).toBeVisible();

  // Mute mic first, then turn camera on -> requests video-only stream (no audio track yet)
  await page.getByRole('button', { name: 'Micro đang bật', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đã tắt micro', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Bật camera', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Tắt camera', exact: true })).toBeVisible();

  // Unmute mic while camera is active -> gracefully requests audio track and attaches it enabled
  await page.getByRole('button', { name: 'Đã tắt micro', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Micro đang bật', exact: true })).toBeVisible();

  const afterUnmute = await page.evaluate(() => {
    const state = (
      window as unknown as {
        __classroomMedia: {
          calls: Array<{ video: boolean; audio: boolean }>;
          tracks: MediaStreamTrack[];
        };
      }
    ).__classroomMedia;
    return {
      calls: state.calls,
      tracks: state.tracks.map((t) => ({
        kind: t.kind,
        enabled: t.enabled,
        readyState: t.readyState,
      })),
    };
  });
  expect(afterUnmute.calls).toEqual([
    { video: false, audio: true },
    { video: true, audio: false },
  ]);
  expect(afterUnmute.tracks).toEqual([
    { kind: 'audio', enabled: true, readyState: 'live' },
    { kind: 'video', enabled: true, readyState: 'live' },
  ]);

  // Mute mic -> live audio track flips enabled=false without calling getUserMedia again
  await page.getByRole('button', { name: 'Micro đang bật', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đã tắt micro', exact: true })).toBeVisible();
  const afterMute = await page.evaluate(() => {
    const state = (
      window as unknown as {
        __classroomMedia: {
          calls: Array<{ video: boolean; audio: boolean }>;
          tracks: MediaStreamTrack[];
        };
      }
    ).__classroomMedia;
    return {
      callCount: state.calls.length,
      audioEnabled: state.tracks.find((t) => t.kind === 'audio')?.enabled,
    };
  });
  expect(afterMute.callCount).toBe(2);
  expect(afterMute.audioEnabled).toBe(false);

  // Leave room -> unmount stops BOTH audio and video tracks cleanly
  await page.getByRole('button', { name: 'Rời phòng', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/student/lich-hoc/${lessonId}`));
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const state = (
          window as unknown as {
            __classroomMedia: { tracks: MediaStreamTrack[] };
          }
        ).__classroomMedia;
        return state.tracks.map((t) => ({ kind: t.kind, readyState: t.readyState }));
      }),
    )
    .toEqual([
      { kind: 'audio', readyState: 'ended' },
      { kind: 'video', readyState: 'ended' },
    ]);
});
