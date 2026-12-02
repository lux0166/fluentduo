export interface IcsLessonEvent {
  id: string;
  starts_at: Date | string;
  ends_at: Date | string;
  student_name: string;
  course_title: string;
  lesson_kind: 'regular' | 'diagnostic';
  status: 'scheduled' | 'completed' | 'no_show' | 'teacher_no_show';
  meeting_url: string | null;
}

export interface IcsStudentLessonEvent {
  id: string;
  starts_at: Date | string;
  ends_at: Date | string;
  teacher_name: string;
  course_title: string;
  lesson_kind: 'regular' | 'diagnostic';
  status: 'scheduled' | 'completed' | 'no_show' | 'teacher_no_show';
  meeting_url: string | null;
}

const ICS_MAX_LINE_OCTETS = 75;

export function formatIcsUtcTimestamp(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid date for ICS timestamp');
  }
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function stripIcsControlChars(value: string): string {
  let clean = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) clean += ch;
  }
  return clean;
}

export function escapeIcsText(value: string): string {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replaceAll('\n', '\\n');

  return stripIcsControlChars(escaped);
}

export function escapeIcsUri(value: string): string {
  return stripIcsControlChars(value);
}

export function foldIcsLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= ICS_MAX_LINE_OCTETS) return line;

  const segments: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of Array.from(line)) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (currentBytes + chBytes > ICS_MAX_LINE_OCTETS && current.length > 0) {
      segments.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) segments.push(current);

  return segments.join('\r\n');
}

interface NormalizedIcsEvent {
  id: string;
  starts_at: Date | string;
  ends_at: Date | string;
  counterparty_name: string;
  course_title: string;
  lesson_kind: 'regular' | 'diagnostic';
  status: 'scheduled' | 'completed' | 'no_show' | 'teacher_no_show';
  meeting_url: string | null;
}

function formatScheduleIcs(
  events: readonly NormalizedIcsEvent[],
  generatedAt: Date,
  options: { prodId: string; calendarName: string },
): string {
  const dtstamp = formatIcsUtcTimestamp(generatedAt);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${options.prodId}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${options.calendarName}`,
  ];

  for (const event of events) {
    const descriptionParts = [`Lesson kind: ${event.lesson_kind}`, `Status: ${event.status}`];
    if (event.meeting_url) {
      descriptionParts.push(`Meeting URL: ${event.meeting_url}`);
    }

    lines.push(
      'BEGIN:VEVENT',
      `UID:lesson-${event.id}@fluentduo.local`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${formatIcsUtcTimestamp(event.starts_at)}`,
      `DTEND:${formatIcsUtcTimestamp(event.ends_at)}`,
      `SUMMARY:${escapeIcsText(`FluentDuo — ${event.counterparty_name} (${event.course_title})`)}`,
      `DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`,
    );
    if (event.meeting_url) {
      lines.push(
        `LOCATION:${escapeIcsText(event.meeting_url)}`,
        `URL:${escapeIcsUri(event.meeting_url)}`,
      );
    }
    lines.push('STATUS:CONFIRMED', 'END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

export function formatTeacherScheduleIcs(
  events: readonly IcsLessonEvent[],
  generatedAt: Date,
): string {
  return formatScheduleIcs(
    events.map((event) => ({
      ...event,
      counterparty_name: event.student_name,
    })),
    generatedAt,
    {
      prodId: '-//FluentDuo//Teacher Schedule//VI',
      calendarName: 'FluentDuo Lịch dạy',
    },
  );
}

export function formatStudentScheduleIcs(
  events: readonly IcsStudentLessonEvent[],
  generatedAt: Date,
): string {
  return formatScheduleIcs(
    events.map((event) => ({
      ...event,
      counterparty_name: event.teacher_name,
    })),
    generatedAt,
    {
      prodId: '-//FluentDuo//Student Schedule//VI',
      calendarName: 'FluentDuo Lịch học',
    },
  );
}
