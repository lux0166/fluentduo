import type { Page } from '@playwright/test';
export const ids = {
  student: '10000000-0000-4000-8000-000000000001',
  teacher: '10000000-0000-4000-8000-000000000002',
  admin: '10000000-0000-4000-8000-000000000003',
  enrollment: '20000000-0000-4000-8000-000000000001',
  course: '30000000-0000-4000-8000-000000000001',
  lesson: '40000000-0000-4000-8000-000000000001',
  availability: '50000000-0000-4000-8000-000000000001',
  payment: '60000000-0000-4000-8000-000000000001',
  notification: '70000000-0000-4000-8000-000000000001',
};
export const course = {
  id: ids.course,
  code: 'EN-1',
  title: 'Giao tiếp công việc',
  package_units: 12,
  price_vnd: 1200000,
  active: true,
  version: 1,
  created_at: '2026-10-30T00:00:00Z',
};
export const enrollment = {
  id: ids.enrollment,
  student_id: ids.student,
  mentor_id: ids.teacher,
  student_display_name: 'Minh Anh',
  mentor_display_name: 'Ngọc Anh',
  course_id: ids.course,
  course_title_snapshot: course.title,
  package_units_snapshot: 12,
  agreed_price_vnd: 1200000,
  status: 'active',
  version: 1,
  created_at: '2026-10-30T00:00:00Z',
};
export const lesson = {
  id: ids.lesson,
  enrollment_id: ids.enrollment,
  student_id: ids.student,
  teacher_id: ids.teacher,
  student_display_name: 'Minh Anh',
  teacher_display_name: 'Ngọc Anh',
  course_title: 'Giao tiếp công việc',
  availability_id: ids.availability,
  starts_at: '2026-11-01T12:00:00Z',
  ends_at: '2026-11-01T13:00:00Z',
  ended_at: null,
  status: 'scheduled',
  meeting_url: null,
  cancellation_reason: null,
  version: 1,
  created_at: '2026-10-30T00:00:00Z',
};
export const payment = {
  id: ids.payment,
  enrollment_id: ids.enrollment,
  amount_vnd: 1200000,
  credit_units: 12,
  method: 'bank_transfer',
  reference: 'FD-TEST-001',
  status: 'pending',
  version: 1,
  created_at: '2026-10-30T00:00:00Z',
};
export const paymentRead = {
  ...payment,
  student_display_name: enrollment.student_display_name,
  course_title_snapshot: enrollment.course_title_snapshot,
};
export const pageOf = (items: unknown[]) => ({ items, next_cursor: null });
export interface ApiCall {
  path: string;
  method: string;
  body: Record<string, unknown>;
  key: string | undefined;
  csrf: string | undefined;
  query: URLSearchParams;
}
interface Reply {
  status?: number;
  body?: unknown;
}
export async function operationsApi(
  page: Page,
  role: 'student' | 'teacher' | 'admin',
  handler: (call: ApiCall) => Reply | undefined,
  authenticated = true,
) {
  const calls: ApiCall[] = [],
    unexpected: string[] = [];
  let signedIn = authenticated;
  const users = (['student', 'teacher', 'admin'] as const).map((r) => ({
    id: ids[r],
    display_name: r === 'student' ? 'Minh Anh' : r === 'teacher' ? 'Ngọc Anh' : 'Quản trị viên',
    email: `${r}@example.test`,
    roles: [r],
    status: 'active',
    version: 1,
    must_change_password: false,
  }));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    let body: Record<string, unknown> = {};
    if (request.postData()) {
      const parsed: unknown = JSON.parse(request.postData() ?? '{}');
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
        body = parsed as Record<string, unknown>;
    }
    const call: ApiCall = {
      path: url.pathname.replace('/api/v1', ''),
      method: request.method(),
      body,
      key: request.headers()['idempotency-key'],
      csrf: request.headers()['x-csrf-token'],
      query: url.searchParams,
    };
    calls.push(call);
    let reply: Reply | undefined;
    if (call.path === '/auth/me')
      reply = signedIn
        ? { body: users.find((u) => u.id === ids[role]) }
        : { status: 401, body: { code: 'UNAUTHENTICATED' } };
    else if (call.path === '/auth/csrf') reply = { body: { csrf_token: 'a'.repeat(64) } };
    else if (call.path === '/auth/sessions' && call.method === 'POST') {
      signedIn = true;
      reply = {
        status: 201,
        body: { user: users.find((u) => u.id === ids[role]), csrf_token: 'b'.repeat(64) },
      };
    } else if (call.path === '/auth/sessions/current' && call.method === 'DELETE') {
      signedIn = false;
      reply = { status: 204 };
    } else reply = handler(call);
    if (!reply && call.method === 'GET') {
      if (call.path === '/enrollments') reply = { body: pageOf([enrollment]) };
      else if (call.path.endsWith('/improvement-cycles')) reply = { body: pageOf([]) };
      else if (call.path.endsWith('/learning-plans') && call.query.get('status') === 'published')
        reply = { body: [] };
      else if (call.path === '/courses') reply = { body: pageOf([course]) };
      else if (call.path === '/users')
        reply = {
          body: pageOf(
            users.filter(
              (u) =>
                !call.query.get('role') || u.roles.some((role) => role === call.query.get('role')),
            ),
          ),
        };
      else if (call.path === '/teachers')
        reply = { body: pageOf([{ id: ids.teacher, display_name: 'Ngọc Anh' }]) };
    }
    if (!reply) {
      unexpected.push(`${call.method} ${call.path}`);
      reply = { status: 404, body: { code: 'NOT_FOUND' } };
    }
    await route.fulfill({
      status: reply.status ?? 200,
      contentType: 'application/json',
      ...(reply.body === undefined ? {} : { body: JSON.stringify(reply.body) }),
    });
  });
  return { calls, unexpected };
}
