import { boolean, list, nullableString, number, record, string } from '@/lib/http/response';

function member<T extends string>(value: unknown, values: readonly T[]): T {
  for (const allowed of values) if (value === allowed) return allowed;
  throw new Error('Trạng thái máy chủ không hợp lệ.');
}
function integer(value: unknown): number {
  const parsed = number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error('Số liệu máy chủ không hợp lệ.');
  return parsed;
}
function page<T>(value: unknown, parse: (value: unknown) => T) {
  const row = record(value);
  return { items: list(row['items']).map(parse), nextCursor: nullableString(row['next_cursor']) };
}
export function parseUser(value: unknown) {
  const row = record(value);
  return {
    id: string(row['id']),
    name: string(row['display_name']),
    email: string(row['email']),
    status: member(row['status'], ['active', 'blocked'] as const),
    version: integer(row['version']),
    roles: list(row['roles']).map((role) => member(role, ['admin', 'teacher', 'student'] as const)),
    mustChangePassword: boolean(row['must_change_password']),
  };
}
export function parseUsers(value: unknown) {
  return page(value, parseUser);
}
export type AdminUser = ReturnType<typeof parseUser>;
export function parseCourse(value: unknown) {
  const row = record(value);
  return {
    id: string(row['id']),
    code: string(row['code']),
    title: string(row['title']),
    units: integer(row['package_units']),
    price: integer(row['price_vnd']),
    active: boolean(row['active']),
  };
}
export function parseCourses(value: unknown) {
  return page(value, parseCourse);
}
export function parseEnrollment(value: unknown) {
  const row = record(value);
  return {
    id: string(row['id']),
    studentId: string(row['student_id']),
    mentorId: string(row['mentor_id']),
    studentName: string(row['student_display_name']),
    mentorName: string(row['mentor_display_name']),
    courseId: string(row['course_id']),
    title: string(row['course_title_snapshot']),
    units: integer(row['package_units_snapshot']),
    price: integer(row['agreed_price_vnd']),
    status: member(row['status'], ['active', 'paused', 'closed'] as const),
    version: integer(row['version']),
  };
}
export function parseEnrollments(value: unknown) {
  return page(value, parseEnrollment);
}
export type AdminEnrollment = ReturnType<typeof parseEnrollment>;
export function parseTeacher(value: unknown) {
  const row = record(value);
  return { id: string(row['id']), name: string(row['display_name']) };
}
export function parseTeachers(value: unknown) {
  return page(value, parseTeacher);
}
export function parsePayment(value: unknown) {
  const row = record(value);
  return {
    id: string(row['id']),
    enrollmentId: string(row['enrollment_id']),
    studentName: string(row['student_display_name']),
    courseTitle: string(row['course_title_snapshot']),
    amount: integer(row['amount_vnd']),
    units: integer(row['credit_units']),
    method: member(row['method'], ['cash', 'bank_transfer'] as const),
    reference: string(row['reference']),
    status: member(row['status'], ['pending', 'confirmed', 'voided'] as const),
    version: integer(row['version']),
    createdAt: string(row['created_at']),
  };
}
export function parsePayments(value: unknown) {
  return page(value, parsePayment);
}
export type AdminPayment = ReturnType<typeof parsePayment>;
export function parseAudit(value: unknown) {
  return page(value, (input) => {
    const row = record(input);
    const metadata = record(row['safe_metadata']);
    return {
      id: string(row['id']),
      action: string(row['action']),
      entityType: string(row['entity_type']),
      entityId: nullableString(row['entity_id']),
      actorId: nullableString(row['actor_id']),
      traceId: string(row['trace_id']),
      createdAt: string(row['created_at']),
      reason: metadata['reason'] === undefined ? null : string(metadata['reason']),
    };
  });
}
export function parseQuality(value: unknown) {
  const row = record(value),
    lessons = record(row['lessons']);
  const nullableNumber = (input: unknown) => (input === null ? null : number(input));
  return {
    count: integer(row['feedback_count']),
    minimum: integer(row['minimum_feedback_count']),
    insufficient: boolean(row['insufficient_data']),
    completed: integer(lessons['completed']),
    noShow: integer(lessons['no_show']),
    cancelled: integer(lessons['cancelled']),
    overdue: integer(lessons['pending_overdue']),
    completionRate: nullableNumber(row['completion_rate']),
    feedbackRate: nullableNumber(row['feedback_rate']),
    satisfaction: nullableNumber(row['average_satisfaction']),
    contentFit: nullableNumber(row['average_content_fit']),
    asOf: string(row['as_of']),
  };
}
export const money = (amount: number) =>
  new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
export const dateTime = (instant: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(instant));
export const enrollmentLabels = { active: 'Đang học', paused: 'Tạm dừng', closed: 'Đã đóng' };
export const paymentLabels = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  voided: 'Đã hủy',
};
export const roleLabels = { student: 'Học viên', teacher: 'Giáo viên', admin: 'Quản trị' };
