import { list, nullableString, number, record, string } from '@/lib/http/response';
export function member<T extends string>(value: unknown, values: readonly T[]): T {
  for (const item of values) if (value === item) return item;
  throw new Error('Trạng thái buổi học không hợp lệ.');
}
export function parseLesson(input: unknown) {
  const r = record(input);
  return {
    id: string(r['id']),
    enrollmentId: string(r['enrollment_id']),
    studentId: string(r['student_id']),
    teacherId: string(r['teacher_id']),
    studentName: nullableString(r['student_display_name'] ?? null),
    teacherName: nullableString(r['teacher_display_name'] ?? null),
    courseTitle: nullableString(r['course_title'] ?? null),
    startsAt: string(r['starts_at']),
    endsAt: string(r['ends_at']),
    endedAt: nullableString(r['ended_at']),
    status: member(r['status'], ['scheduled', 'completed', 'no_show', 'cancelled'] as const),
    meetingUrl: nullableString(r['meeting_url']),
    cancellationReason: nullableString(r['cancellation_reason']),
    version: number(r['version']),
  };
}
export type Lesson = ReturnType<typeof parseLesson>;
export function parseLessons(input: unknown) {
  return list(record(input)['items']).map(parseLesson);
}
export function parseEnrollments(input: unknown) {
  return list(record(input)['items']).map((value) => {
    const r = record(value);
    return {
      id: string(r['id']),
      studentId: string(r['student_id']),
      mentorId: string(r['mentor_id']),
      title: string(r['course_title_snapshot']),
      status: member(r['status'], ['active', 'paused', 'closed'] as const),
    };
  });
}
export function parseSlots(input: unknown) {
  return list(input).map((value) => {
    const r = record(value);
    return {
      id: string(r['availability_id']),
      teacherId: string(r['teacher_id']),
      startsAt: string(r['starts_at']),
      endsAt: string(r['ends_at']),
    };
  });
}
export function parseAvailabilities(input: unknown) {
  return list(record(input)['items']).map((value) => {
    const r = record(value);
    return {
      id: string(r['id']),
      startsAt: string(r['starts_at']),
      endsAt: string(r['ends_at']),
      version: number(r['version']),
    };
  });
}
export function parseLedger(input: unknown) {
  const r = record(input),
    t = record(r['totals']);
  return {
    totals: {
      available: number(t['available']),
      reserved: number(t['reserved']),
      consumed: number(t['consumed']),
    },
    items: list(r['items']).map((value) => {
      const e = record(value);
      return {
        id: string(e['id']),
        kind: member(e['kind'], ['grant', 'reserve', 'release', 'consume'] as const),
        lessonId: nullableString(e['lesson_id']),
        paymentId: nullableString(e['payment_id']),
        available: number(e['available_delta']),
        reserved: number(e['reserved_delta']),
        consumed: number(e['consumed_delta']),
        time: string(e['created_at']),
      };
    }),
    nextCursor: nullableString(r['next_cursor']),
  };
}
export function parseNote(input: unknown) {
  const r = record(input);
  return {
    summary: string(r['summary']),
    strengths: string(r['strengths']),
    improvements: string(r['improvements']),
    version: number(r['version']),
  };
}
export function parseFeedback(input: unknown) {
  const r = record(input);
  return {
    satisfaction: number(r['satisfaction']),
    contentFit: number(r['content_fit']),
    comment: string(r['comment']),
  };
}
export const dateTime = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
export const time = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
export const localDate = (value = new Date()) =>
  new Date(value.getTime() + 7 * 3600000).toISOString().slice(0, 10);
export const localInput = (instant: string) =>
  new Date(new Date(instant).getTime() + 7 * 3600000).toISOString().slice(0, 16);
export function dateRange(date: string, days = 7) {
  const from = new Date(`${date}T00:00:00+07:00`),
    to = new Date(from.getTime() + days * 86400000);
  if (!Number.isFinite(from.getTime())) throw new Error('Ngày không hợp lệ.');
  return { from: from.toISOString(), to: to.toISOString() };
}
export const lessonLabels = {
  scheduled: 'Đã lên lịch',
  completed: 'Đã hoàn thành',
  no_show: 'Vắng mặt',
  cancelled: 'Đã hủy',
};
