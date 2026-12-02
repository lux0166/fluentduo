import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  downloadStudentScheduleIcs,
  downloadTeacherScheduleIcs,
  googleCalendarLessonUrl,
} from '../src/calendar-export';

test('googleCalendarLessonUrl formats UTC dates, URL-encodes parameters, and keeps only HTTPS meeting locations', () => {
  const urlString = googleCalendarLessonUrl({
    starts_at: '2026-11-26T09:30:00+07:00',
    ends_at: '2026-11-26T10:30:00+07:00',
    student_name: 'Nguyễn Minh Hà',
    course_title_snapshot: 'IELTS Speaking & Writing',
    lesson_kind: 'diagnostic',
    meeting_url: 'https://meet.google.com/abc-defg-hij',
  });

  const parsed = new URL(urlString);
  assert.equal(parsed.origin + parsed.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(parsed.searchParams.get('action'), 'TEMPLATE');
  assert.equal(parsed.searchParams.get('dates'), '20261126T023000Z/20261126T033000Z');
  assert.match(parsed.searchParams.get('text') ?? '', /IELTS Speaking & Writing/);
  assert.match(parsed.searchParams.get('text') ?? '', /Nguyễn Minh Hà/);
  assert.match(parsed.searchParams.get('details') ?? '', /đánh giá đầu vào/i);
  assert.equal(parsed.searchParams.get('location'), 'https://meet.google.com/abc-defg-hij');
});

test('googleCalendarLessonUrl drops unsafe or non-HTTPS meeting URLs from location and details', () => {
  for (const unsafeUrl of [
    'http://meet.google.com/insecure',
    'javascript:alert(1)',
    'https://user:pass@meet.google.com/abc',
    null,
  ]) {
    const parsed = new URL(
      googleCalendarLessonUrl({
        starts_at: '2026-11-26T03:00:00.000Z',
        ends_at: '2026-11-26T04:00:00.000Z',
        student_name: 'Phạm Quốc Bảo',
        course_title_snapshot: 'Giao tiếp 1-1',
        meeting_url: unsafeUrl,
      }),
    );
    assert.equal(parsed.searchParams.get('location'), null);
    assert.doesNotMatch(parsed.searchParams.get('details') ?? '', /insecure|javascript|user:pass/);
  }
});

test('downloadTeacherScheduleIcs fetches /api/v1/teacher/schedule.ics with text/calendar Accept header and extracts filename', async (t) => {
  const requests: Array<{ input: string; accept: string | null; credentials: string | undefined }> =
    [];
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    requests.push({
      input,
      accept: headers.get('Accept'),
      credentials: init?.credentials,
    });
    return new Response('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'attachment; filename="teacher-2026-11-23.ics"',
      },
    });
  });

  let clickedDownload = '';
  let clickedHref = '';
  let revokedUrl = '';
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  URL.createObjectURL = () => 'blob:mock-ics-url';
  URL.revokeObjectURL = (value: string) => {
    revokedUrl = value;
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: {
      body: {
        append() {},
      },
      createElement() {
        return {
          href: '',
          download: '',
          style: {},
          click() {
            clickedHref = this.href;
            clickedDownload = this.download;
          },
          remove() {},
        };
      },
    },
  });

  try {
    const filename = await downloadTeacherScheduleIcs(
      '2026-11-23T00:00:00.000Z',
      '2026-11-30T00:00:00.000Z',
    );
    assert.equal(filename, 'teacher-2026-11-23.ics');
    assert.equal(clickedDownload, 'teacher-2026-11-23.ics');
    assert.equal(clickedHref, 'blob:mock-ics-url');
    assert.equal(revokedUrl, 'blob:mock-ics-url');
    assert.equal(requests.length, 1);
    assert.equal(
      requests[0]?.input,
      '/api/v1/teacher/schedule.ics?from=2026-11-23T00%3A00%3A00.000Z&to=2026-11-30T00%3A00%3A00.000Z',
    );
    assert.equal(requests[0]?.accept, 'text/calendar');
    assert.equal(requests[0]?.credentials, 'same-origin');

    const studentFilename = await downloadStudentScheduleIcs(
      '2026-11-23T00:00:00.000Z',
      '2026-11-30T00:00:00.000Z',
    );
    assert.equal(studentFilename, 'teacher-2026-11-23.ics');
    assert.equal(
      requests[1]?.input,
      '/api/v1/student/schedule.ics?from=2026-11-23T00%3A00%3A00.000Z&to=2026-11-30T00%3A00%3A00.000Z',
    );
  } finally {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    if (originalDocument) {
      Object.defineProperty(globalThis, 'document', originalDocument);
    } else {
      Reflect.deleteProperty(globalThis, 'document');
    }
  }
});
