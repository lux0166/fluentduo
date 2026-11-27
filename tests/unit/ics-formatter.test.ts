import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  escapeIcsText,
  escapeIcsUri,
  foldIcsLine,
  formatIcsUtcTimestamp,
  formatTeacherScheduleIcs,
  type IcsLessonEvent,
} from '../../apps/api/src/modules/scheduling/ics.formatter';

test('formatIcsUtcTimestamp converts Date and offset ISO strings to UTC YYYYMMDDTHHMMSSZ', () => {
  assert.equal(formatIcsUtcTimestamp(new Date('2026-11-26T08:05:09.123Z')), '20261126T080509Z');
  assert.equal(formatIcsUtcTimestamp('2026-11-26T15:00:00+07:00'), '20261126T080000Z');
});

test('escapeIcsText escapes backslashes, separators, newlines, and strips ASCII control chars', () => {
  const injection = 'Minh\r\nBEGIN:VALARM\r\nACTION:DISPLAY';
  const escaped = escapeIcsText(injection);
  assert.equal(escaped, 'Minh\\nBEGIN:VALARM\\nACTION:DISPLAY');
  assert.ok(!escaped.includes('\r'));
  assert.ok(!escaped.includes('\n'));

  const complex = 'A\\B;C,D\nE\rF\0\t\x1f\x7fG';
  assert.equal(escapeIcsText(complex), 'A\\\\B\\;C\\,D\\nE\\nFG');
});

test('escapeIcsUri preserves commas and semicolons while stripping CR, LF, and control chars including DEL', () => {
  const rawUri = 'https://meet.google.com/abc-defg-hij?a=1,2;b=3\r\n\x00\x1f\x7f';
  assert.equal(escapeIcsUri(rawUri), 'https://meet.google.com/abc-defg-hij?a=1,2;b=3');
});

test('foldIcsLine folds long UTF-8 Vietnamese lines at whole code point boundaries within 75 octets', () => {
  const shortLine = 'SUMMARY:FluentDuo — Minh (IELTS)';
  assert.equal(foldIcsLine(shortLine), shortLine);

  const original =
    'DESCRIPTION:Buổi học Tiếng Việt nâng cao — Học viên Nguyễn Hoàng Minh Anh (Lộ trình luyện thi IELTS 7.5+ buổi tối thứ Tư hàng tuần 🎓📚✨)';
  const folded = foldIcsLine(original);
  const physicalLines = folded.split('\r\n');
  assert.ok(physicalLines.length > 1, 'Expected long Vietnamese line to fold');

  for (const [i, segment] of physicalLines.entries()) {
    assert.ok(
      Buffer.byteLength(segment, 'utf8') <= 75,
      `Line ${i} exceeded 75 UTF-8 bytes (${Buffer.byteLength(segment, 'utf8')})`,
    );
    if (i > 0) {
      assert.ok(segment.startsWith(' '), `Continuation line ${i} must start with single space`);
    }
  }

  const unfolded = folded.replaceAll('\r\n ', '');
  assert.equal(Buffer.from(unfolded, 'utf8').toString('utf8'), original);
  assert.ok(!unfolded.includes('\uFFFD'), 'Unfolded UTF-8 text must not contain replacement chars');
});

test('formatTeacherScheduleIcs emits valid VCALENDAR/VEVENT, prevents CRLF injection, and folds lines', () => {
  const generatedAt = new Date('2026-11-26T08:00:00Z');
  const events: IcsLessonEvent[] = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      starts_at: new Date('2026-11-26T12:00:00Z'),
      ends_at: new Date('2026-11-26T13:00:00Z'),
      student_name: 'Minh\r\nBEGIN:VALARM\r\nACTION:DISPLAY',
      course_title: 'IELTS Intensive; Speaking, Writing & Vocabulary nâng cao tiếng Việt',
      lesson_kind: 'regular',
      status: 'scheduled',
      meeting_url: 'https://meet.google.com/abc-defg-hij?a=1,2;b=3\x7f',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      starts_at: '2026-11-27T02:00:00Z',
      ends_at: '2026-11-27T03:00:00Z',
      student_name: 'Lan Anh',
      course_title: 'Diagnostic',
      lesson_kind: 'diagnostic',
      status: 'completed',
      meeting_url: null,
    },
  ];

  const ics = formatTeacherScheduleIcs(events, generatedAt);
  assert.ok(ics.endsWith('\r\n'), 'ICS output must end with trailing CRLF');

  const physicalLines = ics.slice(0, -2).split('\r\n');
  for (const line of physicalLines) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `Physical line exceeded 75 bytes: ${line}`);
    assert.ok(!line.startsWith('BEGIN:VALARM'), `Raw injected VALARM line found: ${line}`);
    assert.ok(!line.startsWith('ACTION:DISPLAY'), `Raw injected ACTION line found: ${line}`);
  }

  const unfoldedLines = ics.replaceAll('\r\n ', '').slice(0, -2).split('\r\n');
  assert.equal(unfoldedLines[0], 'BEGIN:VCALENDAR');
  assert.ok(unfoldedLines.includes('VERSION:2.0'));
  assert.ok(unfoldedLines.includes('PRODID:-//FluentDuo//Teacher Schedule//VI'));
  assert.ok(unfoldedLines.includes('CALSCALE:GREGORIAN'));
  assert.ok(unfoldedLines.includes('METHOD:PUBLISH'));
  assert.ok(unfoldedLines.includes('X-WR-CALNAME:FluentDuo Lịch dạy'));
  assert.ok(
    unfoldedLines.includes('UID:lesson-11111111-1111-4111-8111-111111111111@fluentduo.local'),
  );
  assert.ok(
    unfoldedLines.includes('UID:lesson-22222222-2222-4222-8222-222222222222@fluentduo.local'),
  );
  assert.ok(
    unfoldedLines.some(
      (line) =>
        line.startsWith('SUMMARY:FluentDuo — Minh\\nBEGIN:VALARM\\nACTION:DISPLAY') &&
        line.includes('IELTS Intensive\\; Speaking\\, Writing'),
    ),
  );
  assert.ok(unfoldedLines.includes('LOCATION:https://meet.google.com/abc-defg-hij?a=1\\,2\\;b=3'));
  assert.ok(unfoldedLines.includes('URL:https://meet.google.com/abc-defg-hij?a=1,2;b=3'));
  assert.equal(
    unfoldedLines.filter((line) => line.startsWith('LOCATION:')).length,
    1,
    'Only lesson with meeting_url should include LOCATION',
  );
  assert.equal(
    unfoldedLines.filter((line) => line.startsWith('URL:')).length,
    1,
    'Only lesson with meeting_url should include URL',
  );
  assert.equal(unfoldedLines.at(-1), 'END:VCALENDAR');
});
