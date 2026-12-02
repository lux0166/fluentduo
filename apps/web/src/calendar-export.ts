import { downloadTextFile, safeHttpsUrl } from './api';

export function downloadTeacherScheduleIcs(fromIso: string, toIso: string): Promise<string> {
  const query = new URLSearchParams({ from: fromIso, to: toIso });
  return downloadTextFile(
    '/teacher/schedule.ics?' + query,
    'text/calendar',
    `fluentduo-schedule-${fromIso.slice(0, 10)}.ics`,
  );
}

export function downloadStudentScheduleIcs(fromIso: string, toIso: string): Promise<string> {
  const query = new URLSearchParams({ from: fromIso, to: toIso });
  return downloadTextFile(
    '/student/schedule.ics?' + query,
    'text/calendar',
    `fluentduo-student-schedule-${fromIso.slice(0, 10)}.ics`,
  );
}

function googleCalendarUtc(iso: string): string {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

export function googleCalendarLessonUrl(lesson: {
  starts_at: string;
  ends_at: string;
  student_name?: string | undefined;
  course_title_snapshot?: string | undefined;
  lesson_kind?: string | undefined;
  meeting_url?: string | null | undefined;
}): string {
  const course = lesson.course_title_snapshot?.trim() || 'Buổi học 1-1';
  const student = lesson.student_name?.trim();
  const title = student ? `FluentDuo · ${course} (${student})` : `FluentDuo · ${course}`;
  const safeUrl = safeHttpsUrl(lesson.meeting_url)?.href;
  const detailLines = [
    lesson.lesson_kind === 'diagnostic' ? 'Buổi đánh giá đầu vào FluentDuo' : 'Buổi học FluentDuo',
    student ? `Học viên: ${student}` : '',
    lesson.course_title_snapshot?.trim() ? `Khóa học: ${lesson.course_title_snapshot.trim()}` : '',
    safeUrl ? `Phòng học: ${safeUrl}` : '',
  ].filter(Boolean);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${googleCalendarUtc(lesson.starts_at)}/${googleCalendarUtc(lesson.ends_at)}`,
    details: detailLines.join('\n'),
  });
  if (safeUrl) params.set('location', safeUrl);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
