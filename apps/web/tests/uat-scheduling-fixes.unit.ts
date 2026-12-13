import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { ApiError } from '../src/api';
import { AvailabilityForm, formatAvailabilityTimezoneNote } from '../src/availability-form';
import { countWeekSlotsByDay } from '../src/booking-calendar';
import { errorMessage } from '../src/copy';
import { setUserTimezone, VIETNAM_TIMEZONE } from '../src/dates';
import { NoAvailableTeachersNotice } from '../src/student-catalog';
import { teacherBreadcrumb } from '../src/teacher-schedule-data';
import { TrialZeroSlotSupportCard } from '../src/trial-booking-panel';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', source: 'export {};', shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { AvailabilityDeleteConfirmation, countActiveLessonsByAvailability } =
  await import('../src/teacher-availability');
const {
  filterSelectableRescheduleSlots,
  isCurrentLessonSlot,
  RescheduleModal,
  RescheduleSlotGrid,
} = await import('../src/lesson-reschedule');
const { buildFutureSlotScanWindow, findFirstAvailableWeekStart } =
  await import('../src/lesson-booking');
const { isTeacherLessonClassroomJoinable, TeacherTodayLessonActions } =
  await import('../src/teacher-today');
const { ClassroomCameraOffOverlay, hasActiveRemoteVideo } = await import('../src/classroom-room');

test('UAT-16 #4: AvailabilityForm renders timezone without duplicating "Giờ" ("Múi giờ: Việt Nam (GMT+7)")', () => {
  setUserTimezone(VIETNAM_TIMEZONE);
  assert.equal(formatAvailabilityTimezoneNote('Asia/Ho_Chi_Minh'), 'Múi giờ: Việt Nam (GMT+7)');
  assert.match(formatAvailabilityTimezoneNote('Asia/Tokyo'), /^Múi giờ: Asia\/Tokyo \(GMT\+9\)$/);

  const html = renderToStaticMarkup(
    createElement(AvailabilityForm, {
      teacherId: 'tea-1',
      close: () => undefined,
      saved: () => undefined,
    }),
  );
  assert.equal(html.includes('Múi giờ Giờ'), false, `Duplicated "Giờ" found in: ${html}`);
  assert.match(html, /Múi giờ:\s*Việt Nam \(GMT\+7\)/);
});

test('UAT-13 & UAT-11 #1: TeacherAvailability excludes cancelled lessons from counts, disables blocked delete button, and uses warning Notice', () => {
  const counts = countActiveLessonsByAvailability([
    { availability_id: 'av-1', status: 'cancelled' },
    { availability_id: 'av-1', status: 'scheduled' },
    { availability_id: 'av-2', status: 'cancelled' },
    { availability_id: 'av-3', status: 'completed' },
    { availability_id: 'av-3', status: 'no_show' },
  ]);
  assert.equal(counts.get('av-1'), 1);
  assert.equal(counts.get('av-2') ?? 0, 0);
  assert.equal(counts.get('av-3'), 2);

  const blockedHtml = renderToStaticMarkup(
    createElement(AvailabilityDeleteConfirmation, {
      availability: {
        starts_at: '2026-12-15T03:00:00.000Z',
        ends_at: '2026-12-15T07:00:00.000Z',
      },
      activeLessonCount: 1,
      busy: false,
      unknownDelete: false,
      onClose: () => undefined,
      onConfirmDelete: () => undefined,
    }),
  );
  assert.ok(blockedHtml.includes('notice-warning'), 'Expected warning notice on blocked delete');
  assert.equal(
    blockedHtml.includes('notice-success'),
    false,
    'Must not use green checkmark notice',
  );
  assert.ok(
    blockedHtml.includes(
      'Khung giờ này đang có 1 buổi học nên hệ thống sẽ giữ lại để bảo vệ lịch học.',
    ),
  );
  assert.match(
    blockedHtml,
    /<button[^>]*class="button destructive"[^>]*disabled=""[^>]*>Xóa giờ rảnh<\/button>/,
  );

  const allowedHtml = renderToStaticMarkup(
    createElement(AvailabilityDeleteConfirmation, {
      availability: {
        starts_at: '2026-12-15T03:00:00.000Z',
        ends_at: '2026-12-15T07:00:00.000Z',
      },
      activeLessonCount: 0,
      busy: false,
      unknownDelete: false,
      onClose: () => undefined,
      onConfirmDelete: () => undefined,
    }),
  );
  assert.equal(allowedHtml.includes('notice-warning'), false);
  assert.match(allowedHtml, /<button class="button destructive">Xóa giờ rảnh<\/button>/);
});

test('UAT-11 #1: student-catalog and trial-booking-panel do not use green-checkmark Notice for unavailable teachers/slots', () => {
  const catalogHtml = renderToStaticMarkup(createElement(NoAvailableTeachersNotice));
  assert.ok(catalogHtml.includes('notice-warning'));
  assert.equal(catalogHtml.includes('notice-success'), false);
  assert.equal(catalogHtml.includes('tabler-icon-check'), false);

  const trialZeroHtml = renderToStaticMarkup(
    createElement(TrialZeroSlotSupportCard, {
      userId: 'stu-1',
      onRecheck: () => undefined,
    }),
  );
  assert.equal(trialZeroHtml.includes('notice-success'), false);
  assert.equal(trialZeroHtml.includes('tabler-icon-check'), false);
});

test('UAT-05: copy.ts returns a clear Vietnamese message for SAME_SLOT', () => {
  const msg = errorMessage(new ApiError('SAME_SLOT', 422));
  assert.notEqual(msg, 'Hãy kiểm tra thông tin đã nhập rồi thử lại.');
  assert.notEqual(msg, 'Chưa thể hoàn tất yêu cầu. Hãy thử lại.');
  assert.match(msg, /trùng với giờ học hiện tại/i);
});

test('UAT-05: RescheduleModal disables/marks current slot as "Giờ hiện tại", excludes it from slotCounts, and scrolls body cleanly above pinned CTA', () => {
  setUserTimezone(VIETNAM_TIMEZONE);
  const currentLesson = {
    availability_id: 'av-1',
    starts_at: '2026-12-15T03:00:00.000Z',
  };
  const slots = [
    {
      availability_id: 'av-1',
      teacher_id: 'tea-1',
      starts_at: '2026-12-15T03:00:00Z', // equivalent timestamp without .000
      ends_at: '2026-12-15T04:00:00Z',
    },
    {
      availability_id: 'av-1',
      teacher_id: 'tea-1',
      starts_at: '2026-12-15T04:00:00.000Z',
      ends_at: '2026-12-15T05:00:00.000Z',
    },
    {
      availability_id: 'av-1',
      teacher_id: 'tea-1',
      starts_at: '2026-12-15T05:00:00.000Z',
      ends_at: '2026-12-15T06:00:00.000Z',
    },
  ];

  const [currentSlot, altSlot] = slots;
  assert.ok(currentSlot && altSlot);
  assert.equal(isCurrentLessonSlot(currentSlot, currentLesson), true);
  assert.equal(isCurrentLessonSlot(altSlot, currentLesson), false);

  const selectable = filterSelectableRescheduleSlots(slots, currentLesson);
  assert.equal(selectable.length, 2);

  const counts = countWeekSlotsByDay(
    selectable,
    '2026-12-14',
    '2026-12-13',
    '2027-01-12',
    VIETNAM_TIMEZONE,
  );
  assert.equal(counts.get('2026-12-15'), 2);

  const gridHtml = renderToStaticMarkup(
    createElement(RescheduleSlotGrid, {
      daySlots: slots,
      lesson: currentLesson,
      busy: false,
      viewerTimezone: VIETNAM_TIMEZONE,
      onSelect: () => undefined,
    }),
  );
  assert.ok(gridHtml.includes('data-current-slot="true"'));
  assert.ok(gridHtml.includes('Giờ hiện tại'));
  // Only the 2 alternative slots are rendered as selectable <button> elements
  const buttonMatches = gridHtml.match(/<button\b/g) ?? [];
  assert.equal(buttonMatches.length, 2);

  // Modal renders scrollable body and pinned footer button inside bounded form
  const modalHtml = renderToStaticMarkup(
    createElement(RescheduleModal, {
      lesson: {
        id: 'les-1',
        enrollment_id: 'enr-1',
        student_id: 'stu-1',
        teacher_id: 'tea-1',
        availability_id: 'av-1',
        starts_at: '2026-12-15T03:00:00.000Z',
        ends_at: '2026-12-15T04:00:00.000Z',
        duration_minutes: 60,
        status: 'scheduled',
        lesson_kind: 'regular',
        meeting_url: null,
        cancellation_policy: null,
        cancellation_reason: null,
        cancelled_at: null,
        ended_at: null,
        version: 1,
        created_at: '2026-12-10T00:00:00.000Z',
        rescheduled_from_id: null,
        reschedule_count: 0,
        series_id: null,
        actions: {
          cancellation: null,
          can_reschedule: true,
          reschedule_block: null,
          reschedule_limit: 2,
          reschedule_notice_hours: 12,
          reschedule_teacher_id: null,
          can_edit_meeting: false,
          reason_max_length: 500,
          earliest_slot: '2026-12-13T10:00:00.000Z',
          latest_slot: '2027-01-12T10:00:00.000Z',
        },
      },
      onClose: () => undefined,
      onRescheduled: () => undefined,
    }),
  );
  assert.ok(modalHtml.includes('data-testid="reschedule-modal-body"'));
  assert.ok(modalHtml.includes('overflow-y-auto'));
  assert.ok(modalHtml.includes('Xác nhận đổi giờ'));
});

test('UAT-11 #6 & UAT-16 #2: teacherBreadcrumb labels classroom as "Phòng học 1-1" and replaces Admin "Vận hành" on all 9 Teacher routes', () => {
  assert.deepEqual(teacherBreadcrumb('/teacher/lop-hoc/lesson-123'), {
    section: 'Giảng dạy',
    page: 'Phòng học 1-1',
  });

  const nineRoutes = [
    '/teacher/tac-vu-ai',
    '/teacher/lich-su-buoi-hoc',
    '/teacher/thang-danh-gia',
    '/teacher/hoc-lieu',
    '/teacher/tin-nhan',
    '/teacher/ho-tro',
    '/teacher/thu-nhap',
    '/teacher/chat-luong',
    '/teacher/thong-bao',
  ];
  for (const route of nineRoutes) {
    const crumb = teacherBreadcrumb(route);
    assert.notEqual(
      crumb.section,
      'Vận hành',
      `Teacher route ${route} must not display Admin section "Vận hành"`,
    );
    assert.ok(crumb.section.length > 0);
    assert.ok(crumb.page.length > 0);
  }
});

test('UAT-11 #2: LessonBooking auto-advance helpers locate first future week with slots when current week (e.g. Sunday) is empty', () => {
  // Opened on Sunday 2026-12-13 (weekStart = 2026-12-07), earliest = Sun 10:00 VN, latest = +30d
  const currentWeekStart = '2026-12-07';
  const earliest = '2026-12-13T03:00:00.000Z';
  const latest = '2027-01-12T01:00:00.000Z';
  const scanWindow = buildFutureSlotScanWindow(
    currentWeekStart,
    earliest,
    latest,
    60,
    VIETNAM_TIMEZONE,
  );
  assert.ok(scanWindow, 'Expected valid future scan window from Monday 2026-12-14');
  // Monday 2026-12-14 00:00 VN = 2026-12-13T17:00:00.000Z
  assert.equal(scanWindow.from, '2026-12-13T17:00:00.000Z');
  assert.ok(Date.parse(scanWindow.to) > Date.parse(scanWindow.from));
  assert.ok(
    Date.parse(scanWindow.to) - Date.parse(scanWindow.from) <=
      Date.parse(latest) - Date.parse(earliest),
  );

  // Monday 2026-12-14 10:00 VN slot advances to weekStart 2026-12-14
  assert.equal(
    findFirstAvailableWeekStart(
      [{ starts_at: '2026-12-14T03:00:00.000Z' }],
      currentWeekStart,
      '2026-12-13',
      '2027-01-12',
      VIETNAM_TIMEZONE,
    ),
    '2026-12-14',
  );

  // If next week is also empty, advances directly to the week of 2026-12-21
  assert.equal(
    findFirstAvailableWeekStart(
      [{ starts_at: '2026-12-23T03:00:00.000Z' }],
      currentWeekStart,
      '2026-12-13',
      '2027-01-12',
      VIETNAM_TIMEZONE,
    ),
    '2026-12-21',
  );

  // Empty future list returns null (keeps clean empty state)
  assert.equal(
    findFirstAvailableWeekStart([], currentWeekStart, '2026-12-13', '2027-01-12', VIETNAM_TIMEZONE),
    null,
  );

  // When limit is still inside current week, scan window is null
  assert.equal(
    buildFutureSlotScanWindow(
      currentWeekStart,
      '2026-12-13T03:00:00.000Z',
      '2026-12-13T15:00:00.000Z',
      60,
      VIETNAM_TIMEZONE,
    ),
    null,
  );
});

test('UAT-11 #6: TeacherToday shows 1-tap "Vào phòng học" button for live and opening-soon lessons only', () => {
  const lesson = {
    id: 'les-live',
    status: 'scheduled',
    starts_at: '2026-12-13T03:00:00.000Z',
    ends_at: '2026-12-13T04:00:00.000Z',
  };

  // 30 minutes before start -> not yet joinable
  assert.equal(
    isTeacherLessonClassroomJoinable(lesson, Date.parse('2026-12-13T02:30:00.000Z')),
    false,
  );
  // 10 minutes before start -> opening soon -> joinable
  assert.equal(
    isTeacherLessonClassroomJoinable(lesson, Date.parse('2026-12-13T02:50:00.000Z')),
    true,
  );
  // During live lesson -> joinable
  assert.equal(
    isTeacherLessonClassroomJoinable(lesson, Date.parse('2026-12-13T03:15:00.000Z')),
    true,
  );
  // After end -> not joinable
  assert.equal(
    isTeacherLessonClassroomJoinable(lesson, Date.parse('2026-12-13T04:00:00.000Z')),
    false,
  );
  // Cancelled or completed -> never joinable
  assert.equal(
    isTeacherLessonClassroomJoinable(
      { ...lesson, status: 'cancelled' },
      Date.parse('2026-12-13T03:15:00.000Z'),
    ),
    false,
  );

  const liveHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherTodayLessonActions, {
        lesson,
        nowMs: Date.parse('2026-12-13T03:15:00.000Z'),
        onOpenBrief: () => undefined,
      }),
    ),
  );
  assert.ok(liveHtml.includes('href="/teacher/lop-hoc/les-live"'));
  assert.ok(liveHtml.includes('Vào phòng học'));

  const futureHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherTodayLessonActions, {
        lesson,
        nowMs: Date.parse('2026-12-13T01:00:00.000Z'),
        onOpenBrief: () => undefined,
      }),
    ),
  );
  assert.equal(futureHtml.includes('Vào phòng học'), false);
  assert.ok(futureHtml.includes('Mở buổi học'));
});

test('UAT-11 #6: Classroom room detects audio-only remote streams and renders participant avatar/initials + mic status when cameras are off', () => {
  const audioOnlyStream = { getVideoTracks: () => [] as MediaStreamTrack[] };
  const liveVideoTrack = { readyState: 'live', enabled: true, muted: false } as MediaStreamTrack;
  const videoStream = { getVideoTracks: () => [liveVideoTrack] };

  // Audio-only stream with both cameras off -> no active remote video
  assert.equal(
    hasActiveRemoteVideo(audioOnlyStream, { audio: true, video: false, screen: false }, true),
    false,
  );
  // Remote turned camera off via media_state even if old track lingers -> false
  assert.equal(
    hasActiveRemoteVideo(videoStream, { audio: true, video: false, screen: false }, true),
    false,
  );
  // Remote camera on -> true
  assert.equal(
    hasActiveRemoteVideo(videoStream, { audio: true, video: true, screen: false }, true),
    true,
  );
  // Remote sharing screen -> true
  assert.equal(
    hasActiveRemoteVideo(videoStream, { audio: false, video: false, screen: true }, true),
    true,
  );

  const bothOffHtml = renderToStaticMarkup(
    createElement(ClassroomCameraOffOverlay, {
      role: 'teacher',
      peerConnected: true,
      peerName: 'Nguyễn Minh An',
      localName: 'Trần Ngọc Mai',
      remoteMedia: { audio: true, video: false, screen: false },
      localMicEnabled: false,
      localCamEnabled: false,
    }),
  );
  assert.ok(bothOffHtml.includes('data-testid="classroom-camera-off-stage"'));
  assert.ok(bothOffHtml.includes('NA'), 'Expected student initials "NA"');
  assert.ok(bothOffHtml.includes('Nguyễn Minh An'));
  assert.ok(bothOffHtml.includes('Micro đang bật'));
  assert.ok(bothOffHtml.includes('Camera đang tắt'));
  assert.ok(bothOffHtml.includes('data-testid="classroom-local-avatar"'));
  assert.ok(bothOffHtml.includes('TM'), 'Expected teacher local initials "TM"');
  assert.ok(bothOffHtml.includes('Mic tắt'));
});
