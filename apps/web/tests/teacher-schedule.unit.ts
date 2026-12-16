import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatPreBriefAgendaFocus } from '../src/teacher-pre-lesson-brief';
import {
  assignTrackLanes,
  availabilitiesForDays,
  availabilityGeometry,
  blockGeometry,
  buildScheduleSearch,
  classifyLessonStatus,
  computeGapLabel,
  computePopoverPosition,
  computeScheduleCoverage,
  computeSlotPrefillFromRatio,
  computeTimelineWindow,
  dayAvailabilitiesForKey,
  formatBlockTime,
  formatHoursTotal,
  groupCoursesFromEnrollments,
  isTriggerVisibleInViewport,
  isValidCalendarDay,
  parseScheduleParams,
  resolveStudentName,
  shouldShowGapLabel,
  studentInitials,
  teacherBreadcrumb,
  vietnamMinutesOfDay,
} from '../src/teacher-schedule-data';

test('classifyLessonStatus distinguishes scheduled, in_progress, needs_attention, completed, and cancelled/no_show', () => {
  const start = '2026-11-25T03:00:00Z'; // 10:00 VN
  const end = '2026-11-25T04:00:00Z'; // 11:00 VN
  const before = Date.parse('2026-11-25T02:30:00Z');
  const during = Date.parse('2026-11-25T03:30:00Z');
  const after = Date.parse('2026-11-25T04:05:00Z');

  assert.equal(
    classifyLessonStatus(
      {
        status: 'scheduled',
        starts_at: start,
        ends_at: end,
        meeting_url: 'https://meet.google.com/abc-defg-hij',
      },
      before,
    ),
    'scheduled',
  );
  // Upcoming lesson without optional external meeting_url is still ready via built-in 1-1 classroom
  assert.equal(
    classifyLessonStatus(
      { status: 'scheduled', starts_at: start, ends_at: end, meeting_url: null },
      before,
    ),
    'scheduled',
  );
  assert.equal(
    classifyLessonStatus(
      { status: 'scheduled', starts_at: start, ends_at: end, meeting_url: null },
      during,
    ),
    'in_progress',
  );
  assert.equal(
    classifyLessonStatus(
      {
        status: 'scheduled',
        starts_at: start,
        ends_at: end,
        meeting_url: 'https://meet.google.com/abc-defg-hij',
      },
      after,
    ),
    'needs_attention',
  );
  assert.equal(
    classifyLessonStatus(
      { status: 'completed', starts_at: start, ends_at: end, meeting_url: null },
      after,
    ),
    'completed',
  );
  assert.equal(
    classifyLessonStatus(
      { status: 'cancelled', starts_at: start, ends_at: end, meeting_url: null },
      before,
    ),
    'cancelled_or_missed',
  );
  assert.equal(
    classifyLessonStatus(
      { status: 'no_show', starts_at: start, ends_at: end, meeting_url: null },
      after,
    ),
    'cancelled_or_missed',
  );
});

test('computeScheduleCoverage separates overdue lessons from upcoming missing-link lessons', () => {
  const now = Date.parse('2026-11-25T05:00:00Z');
  const stats = computeScheduleCoverage(
    [
      // Upcoming with link -> ready
      {
        status: 'scheduled',
        ends_at: '2026-11-25T07:00:00Z',
        meeting_url: 'https://meet.google.com/abc-defg-hij',
      },
      // Upcoming without link -> missingLinkCount
      {
        status: 'scheduled',
        ends_at: '2026-11-25T08:00:00Z',
        meeting_url: null,
      },
      // Overdue with link -> overdueCount only
      {
        status: 'scheduled',
        ends_at: '2026-11-25T04:00:00Z',
        meeting_url: 'https://meet.google.com/abc-defg-hij',
      },
      // Overdue without link -> overdueCount only (never counted as upcoming missing link)
      {
        status: 'scheduled',
        ends_at: '2026-11-25T03:00:00Z',
        meeting_url: null,
      },
      // Completed and cancelled are excluded from scheduled readiness
      { status: 'completed', ends_at: '2026-11-25T02:00:00Z', meeting_url: null },
      { status: 'cancelled', ends_at: '2026-11-25T09:00:00Z', meeting_url: null },
    ],
    now,
  );
  assert.deepEqual(stats, {
    scheduledCount: 4,
    readyCount: 2,
    missingLinkCount: 1,
    overdueCount: 2,
    needsAttentionCount: 2,
  });
});

test('vietnamMinutesOfDay converts UTC timestamps accurately to Asia/Ho_Chi_Minh', () => {
  assert.equal(vietnamMinutesOfDay('2026-11-25T00:00:00Z'), 7 * 60);
  assert.equal(vietnamMinutesOfDay('2026-11-25T16:45:00Z'), 23 * 60 + 45);
  assert.equal(vietnamMinutesOfDay('2026-11-25T17:15:00Z'), 15);
});

test('computeTimelineWindow defaults to [7, 21] and expands for early/late lessons', () => {
  const def = computeTimelineWindow([]);
  assert.equal(def.startHour, 7);
  assert.equal(def.endHour, 21);
  assert.equal(def.hours[0], 7);
  assert.equal(def.hours.at(-1), 21);

  const expanded = computeTimelineWindow([
    { starts_at: '2026-11-24T22:30:00Z', ends_at: '2026-11-24T23:30:00Z' }, // 05:30 - 06:30 VN
    { starts_at: '2026-11-25T14:30:00Z', ends_at: '2026-11-25T15:45:00Z' }, // 21:30 - 22:45 VN
  ]);
  assert.equal(expanded.startHour, 5);
  assert.equal(expanded.endHour, 23);
});

test('computeTimelineWindow clamps overnight/multi-day availabilities and scopes Day mode availabilities', () => {
  const overnight = computeTimelineWindow(
    [],
    [
      // 22:00 VN on 25th to 08:00 VN on 26th
      { starts_at: '2026-11-25T15:00:00Z', ends_at: '2026-11-26T01:00:00Z' },
    ],
  );
  assert.equal(overnight.startHour, 7);
  assert.equal(overnight.endHour, 21);

  const multiDay = [
    {
      id: 'a1',
      // Mon 2026-11-23 08:00 VN -> Wed 2026-11-25 18:00 VN
      starts_at: '2026-11-23T01:00:00Z',
      ends_at: '2026-11-25T11:00:00Z',
    },
    {
      id: 'a2',
      // Thu 2026-11-26 05:00 VN -> 06:30 VN (different day!)
      starts_at: '2026-11-25T22:00:00Z',
      ends_at: '2026-11-25T23:30:00Z',
    },
  ];
  const tuesdayOnly = availabilitiesForDays(multiDay, ['2026-11-24']);
  assert.equal(tuesdayOnly.length, 1);
  const tuesdayWindow = computeTimelineWindow([], tuesdayOnly);
  assert.equal(tuesdayWindow.startHour, 7);
  assert.equal(tuesdayWindow.endHour, 21);

  const thursdayWindow = computeTimelineWindow([], availabilitiesForDays(multiDay, ['2026-11-26']));
  assert.equal(thursdayWindow.startHour, 5);
  assert.equal(thursdayWindow.endHour, 21);

  const dayBands = dayAvailabilitiesForKey(multiDay, '2026-11-24');
  assert.equal(dayBands.length, 1);
  assert.equal(dayBands[0]?.startsAt, '2026-11-23T17:00:00.000Z');
  assert.equal(dayBands[0]?.endsAt, '2026-11-24T17:00:00.000Z');
});

test('blockGeometry calculates accurate non-overlapping percentages for 1h and adjacent 30m lessons', () => {
  const geom = blockGeometry('2026-11-25T03:00:00Z', '2026-11-25T04:00:00Z', 7, 21);
  // 10:00 - 11:00 out of 07:00 - 21:00 (14 hours): left = 3/14 = 21.429%, width = 1/14 = 7.143%
  assert.equal(Math.round(geom.leftPct), 21);
  assert.equal(Math.round(geom.widthPct), 7);

  // Adjacent 30-minute lessons 10:00-10:30 and 10:30-11:00 must not visually overlap
  const firstHalf = blockGeometry('2026-11-25T03:00:00Z', '2026-11-25T03:30:00Z', 7, 21);
  const secondHalf = blockGeometry('2026-11-25T03:30:00Z', '2026-11-25T04:00:00Z', 7, 21);
  assert.ok(firstHalf.leftPct + firstHalf.widthPct <= secondHalf.leftPct + 0.001);
});

test('availabilityGeometry omits out-of-window overnight segments and clips partial overlaps accurately', () => {
  // 22:00 - 24:00 VN on a 07:00 - 21:00 window -> completely outside -> null (no phantom band)
  assert.equal(availabilityGeometry('2026-11-25T15:00:00Z', '2026-11-25T17:00:00Z', 7, 21), null);
  // 00:00 - 06:00 VN on a 07:00 - 21:00 window -> completely outside -> null
  assert.equal(availabilityGeometry('2026-11-24T17:00:00Z', '2026-11-24T23:00:00Z', 7, 21), null);
  // 20:30 - 24:00 VN -> partially intersects 20:30 - 21:00 (exact 0.5/14 width at 13.5/14 left)
  const partial = availabilityGeometry('2026-11-25T13:30:00Z', '2026-11-25T17:00:00Z', 7, 21);
  assert.ok(partial);
  assert.equal(partial.leftPct, Number(((13.5 / 14) * 100).toFixed(3)));
  assert.equal(partial.widthPct, Number(((0.5 / 14) * 100).toFixed(3)));
});

test('computeGapLabel formats minutes and hours up to 3h and ignores overlaps or huge gaps', () => {
  assert.equal(computeGapLabel('2026-11-25T03:00:00Z', '2026-11-25T03:15:00Z'), '15p');
  assert.equal(computeGapLabel('2026-11-25T03:00:00Z', '2026-11-25T04:00:00Z'), '1g');
  assert.equal(computeGapLabel('2026-11-25T03:00:00Z', '2026-11-25T04:30:00Z'), '1g30');
  assert.equal(computeGapLabel('2026-11-25T03:00:00Z', '2026-11-25T03:00:00Z'), null);
  assert.equal(computeGapLabel('2026-11-25T03:00:00Z', '2026-11-25T08:00:00Z'), null);
});

test('shouldShowGapLabel suppresses labels that would collide with adjacent block borders', () => {
  // 2.2% of 1040px = 22.9px -> too narrow for "1g30"
  const tight = shouldShowGapLabel(20, 22.2, 1040, '1g30');
  assert.equal(tight.visible, false);

  // Overlapping visual edge from minWidthPct
  const negative = shouldShowGapLabel(25, 24, 1040, '15p');
  assert.equal(negative.visible, false);

  // 7% of 1040px = 72.8px -> plenty of room
  const roomy = shouldShowGapLabel(20, 27, 1040, '1g30');
  assert.equal(roomy.visible, true);
  assert.equal(roomy.centerPct, 23.5);
});

test('computePopoverPosition flips above trigger near bottom edge and clamps to viewport', () => {
  // Enough room below
  const below = computePopoverPosition(
    { top: 120, bottom: 166, left: 300, width: 104 },
    { width: 344, height: 320 },
    { width: 1440, height: 900 },
  );
  assert.equal(below.top, 174);
  assert.equal(below.left, 300);

  // Near bottom edge with 320px tall popover -> must flip above trigger instead of clipping
  const above = computePopoverPosition(
    { top: 680, bottom: 726, left: 1300, width: 104 },
    { width: 344, height: 320 },
    { width: 1440, height: 800 },
  );
  assert.equal(above.top, 680 - 320 - 8);
  assert.equal(above.left, 1440 - 344 - 12);

  // Very short viewport -> clamps top >= margin and sets bounded maxHeight
  const short = computePopoverPosition(
    { top: 150, bottom: 196, left: 20, width: 104 },
    { width: 344, height: 400 },
    { width: 1024, height: 300 },
  );
  assert.equal(short.top, 12);
  assert.equal(short.maxHeight, 276);
});

test('isTriggerVisibleInViewport detects triggers scrolled outside viewport, sticky header, or sticky column', () => {
  const viewport = { width: 1280, height: 800 };
  const container = { left: 480, right: 1240 }; // after 220px sticky column

  assert.equal(
    isTriggerVisibleInViewport(
      { top: 200, bottom: 246, left: 500, right: 600 },
      container,
      viewport,
      60,
    ),
    true,
  );
  assert.equal(
    isTriggerVisibleInViewport(
      { top: 10, bottom: 56, left: 500, right: 600 },
      container,
      viewport,
      60,
    ),
    false,
  );
  assert.equal(
    isTriggerVisibleInViewport(
      { top: 200, bottom: 246, left: 360, right: 470 },
      container,
      viewport,
      60,
    ),
    false,
  );
});

test('URL schedule param helpers validate dates, preserve filters, and keep default /teacher clean', () => {
  assert.equal(isValidCalendarDay('2026-11-25'), true);
  assert.equal(isValidCalendarDay('2026-02-30'), false);
  assert.equal(isValidCalendarDay('invalid'), false);

  const def = parseScheduleParams(new URLSearchParams(), '2026-11-25');
  assert.deepEqual(def, {
    focusDay: '2026-11-25',
    viewMode: 'week',
    groupBy: 'day',
    courseFilter: '',
    statusFilter: '',
  });
  assert.equal(buildScheduleSearch(def, '2026-11-25').toString(), '');

  const invalidDate = parseScheduleParams(
    new URLSearchParams('ngay=2026-02-30&xem=day&khoa=IELTS+Speaking&trang-thai=needs_attention'),
    '2026-11-25',
  );
  assert.deepEqual(invalidDate, {
    focusDay: '2026-11-25',
    viewMode: 'day',
    groupBy: 'student',
    courseFilter: 'IELTS Speaking',
    statusFilter: 'needs_attention',
  });

  const encoded = buildScheduleSearch(
    {
      focusDay: '2026-11-28',
      viewMode: 'day',
      groupBy: 'day',
      courseFilter: 'Giao tiếp',
      statusFilter: 'scheduled',
    },
    '2026-11-25',
  );
  assert.equal(encoded.get('ngay'), '2026-11-28');
  assert.equal(encoded.get('xem'), 'day');
  assert.equal(encoded.get('nhom'), 'day');
  assert.equal(encoded.get('khoa'), 'Giao tiếp');
  assert.equal(encoded.get('trang-thai'), 'scheduled');
});

test('computeSlotPrefillFromRatio snaps clicked track position to 30m increments in Vietnam time', () => {
  // Window 07:00 - 21:00 (14h). Ratio 0.25 => 07:00 + 3.5h = 10:30 VN (03:30Z -> 04:30Z)
  const mid = computeSlotPrefillFromRatio('2026-11-25', 0.25, 7, 21);
  assert.equal(mid.starts_at, '2026-11-25T03:30:00.000Z');
  assert.equal(mid.ends_at, '2026-11-25T04:30:00.000Z');

  // Near right edge (ratio 0.99) clamps to 20:00 - 21:00 VN (13:00Z -> 14:00Z)
  const end = computeSlotPrefillFromRatio('2026-11-25', 0.99, 7, 21);
  assert.equal(end.starts_at, '2026-11-25T13:00:00.000Z');
  assert.equal(end.ends_at, '2026-11-25T14:00:00.000Z');

  // Negative or NaN clamps cleanly to startHour
  const neg = computeSlotPrefillFromRatio('2026-11-25', Number.NaN, 7, 21);
  assert.equal(neg.starts_at, '2026-11-25T00:00:00.000Z');
  assert.equal(neg.ends_at, '2026-11-25T01:00:00.000Z');
});

test('assignTrackLanes stacks overlapping lessons and reuses lanes for sequential lessons', () => {
  const placed = assignTrackLanes([
    { id: 'b', starts_at: '2026-11-25T03:30:00Z', ends_at: '2026-11-25T04:30:00Z' },
    { id: 'a', starts_at: '2026-11-25T03:00:00Z', ends_at: '2026-11-25T04:00:00Z' },
    { id: 'c', starts_at: '2026-11-25T04:00:00Z', ends_at: '2026-11-25T05:00:00Z' },
  ]);
  assert.deepEqual(
    placed.map((p) => [p.lesson.id, p.lane]),
    [
      ['a', 0],
      ['b', 1],
      ['c', 0],
    ],
  );
});

test('resolveStudentName prioritizes resolved profile map over enrollment fallback', () => {
  const map = new Map([['s1', 'Nguyễn Minh Hà']]);
  assert.equal(resolveStudentName('s1', map, 'Old Name'), 'Nguyễn Minh Hà');
  assert.equal(resolveStudentName('s2', map, 'Trần Thu Thảo'), 'Trần Thu Thảo');
  assert.equal(resolveStudentName('s3', map, '   '), 'Học viên');
  assert.equal(resolveStudentName('s4', map, undefined), 'Học viên');
});

test('formatHoursTotal, formatBlockTime, studentInitials, teacherBreadcrumb, and groupCoursesFromEnrollments work accurately', () => {
  assert.equal(
    formatHoursTotal([
      { starts_at: '2026-11-25T01:00:00Z', ends_at: '2026-11-25T02:00:00Z', status: 'scheduled' },
      { starts_at: '2026-11-25T03:00:00Z', ends_at: '2026-11-25T04:30:00Z', status: 'completed' },
      { starts_at: '2026-11-25T05:00:00Z', ends_at: '2026-11-25T06:00:00Z', status: 'cancelled' },
    ]),
    '2,5 g',
  );
  assert.equal(formatBlockTime('2026-11-25T03:00:00Z', '2026-11-25T04:00:00Z'), '10:00 - 11:00');
  assert.equal(studentInitials('Nguyễn Minh Hà'), 'NH');
  assert.equal(studentInitials('Lan'), 'LA');
  assert.deepEqual(teacherBreadcrumb('/teacher'), { section: 'Giảng dạy', page: 'Lịch dạy' });
  assert.deepEqual(teacherBreadcrumb('/teacher/hom-nay'), {
    section: 'Giảng dạy',
    page: 'Hôm nay',
  });
  assert.deepEqual(teacherBreadcrumb('/teacher/bai-tap'), {
    section: 'Giảng dạy',
    page: 'Bài tập',
  });
  assert.deepEqual(teacherBreadcrumb('/teacher/tac-vu-ai'), {
    section: 'Giảng dạy',
    page: 'Trợ lý AI',
  });
  assert.deepEqual(teacherBreadcrumb('/teacher/lich-su-buoi-hoc'), {
    section: 'Giảng dạy',
    page: 'Lịch sử buổi dạy',
  });
  assert.deepEqual(teacherBreadcrumb('/teacher/buoi-hoc/abc'), {
    section: 'Giảng dạy',
    page: 'Chi tiết buổi học',
  });
  assert.deepEqual(teacherBreadcrumb('/teacher/lop-hoc/abc'), {
    section: 'Giảng dạy',
    page: 'Phòng học 1-1',
  });
  assert.deepEqual(teacherBreadcrumb('/teacher/danh-gia'), {
    section: 'Học viên',
    page: 'Đánh giá năng lực',
  });
  assert.deepEqual(teacherBreadcrumb('/teacher/hoc-lieu'), {
    section: 'Học liệu',
    page: 'Thư viện học liệu',
  });
  assert.deepEqual(teacherBreadcrumb('/teacher/de-thi/tao-de'), {
    section: 'Giảng dạy',
    page: 'Studio Tạo đề',
  });

  const agendaPayload = formatPreBriefAgendaFocus({
    progress_highlights: ['Đạt 75% bài thi B2'],
    top_gaps: [{ area: 'Grammar', evidence: 'Sai thì quá khứ', action: 'Chữa 3 câu mẫu' }],
    warmup_script_5min: 'Phút 1-2: Ôn lại 3 thẻ FSRS. Phút 3-5: Sửa 2 câu thì quá khứ.',
    suggested_agenda_focus: 'Tập trung chữa lỗi thì quá khứ và luyện phát âm -ed.',
  });
  assert.equal(agendaPayload.focus_prompt, 'Tập trung chữa lỗi thì quá khứ và luyện phát âm -ed.');
  assert.ok(agendaPayload.warmup_tasks.includes('Ôn lại 3 thẻ FSRS'));

  const clipped = dayAvailabilitiesForKey(
    [{ id: 'avail-42', starts_at: '2026-11-25T02:00:00Z', ends_at: '2026-11-25T05:00:00Z' }],
    '2026-11-25',
  );
  assert.equal(clipped.length, 1);
  assert.equal(clipped[0]?.availabilityId, 'avail-42');

  const courses = groupCoursesFromEnrollments([
    { id: '1', course_title_snapshot: 'IELTS Speaking', status: 'active' },
    { id: '2', course_title_snapshot: 'IELTS Speaking', status: 'paused' },
    { id: '3', course_title_snapshot: 'Giao tiếp 1-1', status: 'active' },
    { id: '4', course_title_snapshot: 'Đã đóng', status: 'closed' },
  ]);
  assert.deepEqual(courses, [
    { courseTitle: 'IELTS Speaking', count: 2, firstEnrollmentId: '1' },
    { courseTitle: 'Giao tiếp 1-1', count: 1, firstEnrollmentId: '3' },
  ]);
});
