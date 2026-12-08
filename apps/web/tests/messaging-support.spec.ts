import { expect, test } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const studentId = '00000000-0000-4000-8000-000000000101';
const teacherId = '00000000-0000-4000-8000-000000000102';
const adminId = '00000000-0000-4000-8000-000000000103';
const enrollmentId = '00000000-0000-4000-8000-000000000201';
const threadId = '00000000-0000-4000-8000-000000000301';
const ticketId = '00000000-0000-4000-8000-000000000401';

function makeUser(role: 'student' | 'teacher' | 'admin', permissions?: string[]): User {
  return {
    id: role === 'student' ? studentId : role === 'teacher' ? teacherId : adminId,
    email: `${role}@example.invalid`,
    display_name:
      role === 'student' ? 'Nguyễn Minh Anh' : role === 'teacher' ? 'Trần Thu Lan' : 'Lê Hoàng Nam',
    roles: [role],
    permissions:
      role === 'admin' ? ((permissions ?? [...ADMIN_PERMISSIONS]) as User['permissions']) : [],
    admin_roles:
      role === 'admin'
        ? [
            {
              id: '00000000-0000-4000-8000-000000000099',
              slug: 'super_admin',
              name: 'Quản trị tối cao',
            },
          ]
        : [],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-10-01T00:00:00Z',
  };
}

test('student and teacher 1-1 chat split-pane marks unread messages read and sends new messages', async ({
  page,
}) => {
  let activeRole: 'student' | 'teacher' = 'student';
  let threadUnread = 1;
  let readMarked = false;
  const messages = [
    {
      id: '00000000-0000-4000-8000-000000000501',
      thread_id: threadId,
      sender_id: teacherId,
      sender_name: 'Trần Thu Lan',
      body: 'Chào em, hôm nay mình ôn Speaking Part 2 nhé.',
      attachment_id: null,
      read_at: null as string | null,
      created_at: '2026-10-24T08:00:00Z',
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = req.method();

    if (path === '/auth/me') return route.fulfill({ json: makeUser(activeRole) });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: '00000000-0000-4000-8000-000000000601',
              course_title_snapshot: 'IELTS Speaking 1-1',
              package_units_snapshot: 10,
              agreed_price_vnd: 5000000,
              onboarding_policy_snapshot: 'flexible',
              onboarding_status: 'ready',
              status: 'active',
              version: 1,
              created_at: '2026-10-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/teacher/roster') {
      return route.fulfill({
        json: {
          items: [
            {
              enrollment_id: enrollmentId,
              student_id: studentId,
              student_name: 'Nguyễn Minh Anh',
              mentor_id: teacherId,
              course_id: '00000000-0000-4000-8000-000000000601',
              course_title: 'IELTS Speaking 1-1',
              package_units: 10,
              onboarding_policy: 'flexible',
              onboarding_status: 'ready',
              status: 'active',
              version: 1,
              created_at: '2026-10-01T00:00:00Z',
            },
          ],
        },
      });
    }
    if (path === '/chat/threads' && method === 'GET') {
      const latest = messages[messages.length - 1] ?? null;
      return route.fulfill({
        json: {
          items: [
            {
              id: threadId,
              enrollment_id: enrollmentId,
              student_id: studentId,
              teacher_id: teacherId,
              student_name: 'Nguyễn Minh Anh',
              teacher_name: 'Trần Thu Lan',
              course_title: 'IELTS Speaking 1-1',
              last_message_at: latest?.created_at ?? null,
              last_message_body: latest?.body ?? null,
              last_message_sender_id: latest?.sender_id ?? null,
              unread_count: threadUnread,
              created_at: '2026-10-20T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/chat/threads/${threadId}/messages` && method === 'GET') {
      return route.fulfill({
        json: { items: [...messages].reverse(), next_cursor: null },
      });
    }
    if (path === `/chat/threads/${threadId}/reads` && method === 'POST') {
      readMarked = true;
      threadUnread = 0;
      const actorId = makeUser(activeRole).id;
      for (const m of messages) {
        if (m.sender_id !== actorId && !m.read_at) {
          m.read_at = '2026-10-24T08:01:00Z';
        }
      }
      return route.fulfill({ json: { updated_count: 1 } });
    }
    if (path === `/chat/threads/${threadId}/messages` && method === 'POST') {
      const body = req.postDataJSON() as { body: string };
      expect(req.headers()['idempotency-key']).toBeTruthy();
      const sender = makeUser(activeRole);
      const next = {
        id: '00000000-0000-4000-8000-000000000502',
        thread_id: threadId,
        sender_id: sender.id,
        sender_name: sender.display_name,
        body: body.body,
        attachment_id: null,
        read_at: null,
        created_at: '2026-10-24T08:05:00Z',
      };
      messages.push(next);
      return route.fulfill({ status: 201, json: next });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  // Student opens /student/tin-nhan
  await page.goto('/student/tin-nhan');
  await expect(page.getByRole('heading', { name: 'Tin nhắn 1-1' })).toBeVisible();
  await expect(page.getByText('Trực tuyến (SSE)')).toHaveCount(0);
  await expect(page.getByText('Trần Thu Lan').first()).toBeVisible();
  await expect(
    page.getByText('Chào em, hôm nay mình ôn Speaking Part 2 nhé.').last(),
  ).toBeVisible();
  await expect.poll(() => readMarked).toBe(true);

  await page.getByLabel('Nội dung tin nhắn').fill('Dạ vâng cô, em đã chuẩn bị xong rồi ạ.');
  await page.getByRole('button', { name: 'Gửi tin nhắn' }).click();
  await expect(page.getByText('Dạ vâng cô, em đã chuẩn bị xong rồi ạ.').last()).toBeVisible();

  // Teacher navigates via sidebar to /teacher/tin-nhan
  activeRole = 'teacher';
  threadUnread = 1;
  await page.goto('/teacher');
  await page
    .locator('.teacher-sidebar')
    .getByRole('link', { name: 'Tin nhắn', exact: true })
    .click();
  await expect(page).toHaveURL(/\/teacher\/tin-nhan/);
  await expect(page.getByText('Nguyễn Minh Anh').first()).toBeVisible();
  await expect(page.getByText('Dạ vâng cô, em đã chuẩn bị xong rồi ạ.').last()).toBeVisible();
});

test('student creates support ticket and admin manages queue with separated internal note tab', async ({
  page,
}) => {
  let activeRole: 'student' | 'admin' = 'student';
  let adminPermissions = [...ADMIN_PERMISSIONS];
  let ticket = {
    id: ticketId,
    ticket_code: 'TKT-AB12CD34',
    requester_id: studentId,
    requester_name: 'Nguyễn Minh Anh',
    requester_role: 'student' as const,
    category: 'billing' as const,
    enrollment_id: enrollmentId,
    lesson_id: null,
    subject: 'Chưa thấy cập nhật buổi học sau khi chuyển khoản',
    status: 'open' as 'open' | 'in_progress' | 'waiting_user' | 'resolved' | 'closed',
    priority: 'high' as 'low' | 'normal' | 'high' | 'urgent',
    assigned_to: null as string | null,
    assigned_to_name: null as string | null,
    sla_due_at: '2026-10-24T20:00:00Z',
    version: 1,
    created_at: '2026-10-24T08:00:00Z',
    updated_at: '2026-10-24T08:00:00Z',
    message_count: 1,
    last_message_at: '2026-10-24T08:00:00Z',
  };
  let created = false;
  const ticketMessages = [
    {
      id: '00000000-0000-4000-8000-000000000701',
      ticket_id: ticketId,
      author_id: studentId,
      author_name: 'Nguyễn Minh Anh',
      is_internal_note: false,
      body: 'Em đã chuyển khoản 3.200.000đ cách đây 15 phút.',
      created_at: '2026-10-24T08:00:00Z',
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = req.method();

    if (path === '/auth/me') return route.fulfill({ json: makeUser(activeRole, adminPermissions) });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'd'.repeat(64) } });
    if (path === '/notifications')
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    if (path === '/enrollments') {
      return route.fulfill({
        json: {
          items: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: '00000000-0000-4000-8000-000000000901',
              course_title_snapshot: 'Giao tiếp 1-1',
              package_units_snapshot: 12,
              agreed_price_vnd: 3200000,
              onboarding_policy_snapshot: 'flexible',
              onboarding_status: 'not_applicable',
              status: 'active',
              version: 1,
              created_at: '2026-10-01T00:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/users') {
      return route.fulfill({ json: { items: [makeUser('admin')], next_cursor: null } });
    }
    if (path === '/support-tickets' && method === 'GET') {
      const items = created || activeRole === 'admin' ? [ticket] : [];
      return route.fulfill({ json: { items, next_cursor: null } });
    }
    if (path === '/support-tickets' && method === 'POST') {
      expect(req.headers()['idempotency-key']).toBeTruthy();
      created = true;
      return route.fulfill({ status: 201, json: { ...ticket, messages: ticketMessages } });
    }
    if (path === `/support-tickets/${ticketId}` && method === 'GET') {
      const visible =
        activeRole === 'admin' ? ticketMessages : ticketMessages.filter((m) => !m.is_internal_note);
      return route.fulfill({ json: { ...ticket, messages: visible } });
    }
    if (path === `/support-tickets/${ticketId}` && method === 'PATCH') {
      const body = req.postDataJSON() as {
        version: number;
        status?: typeof ticket.status;
        priority?: typeof ticket.priority;
        assigned_to?: string | null;
      };
      ticket = {
        ...ticket,
        status: body.status ?? ticket.status,
        priority: body.priority ?? ticket.priority,
        assigned_to: body.assigned_to !== undefined ? body.assigned_to : ticket.assigned_to,
        assigned_to_name:
          body.assigned_to === adminId
            ? 'Lê Hoàng Nam'
            : body.assigned_to === null
              ? null
              : ticket.assigned_to_name,
        version: ticket.version + 1,
      };
      return route.fulfill({ json: { ...ticket, messages: ticketMessages } });
    }
    if (path === `/support-tickets/${ticketId}/messages` && method === 'POST') {
      const body = req.postDataJSON() as { body: string; is_internal_note?: boolean };
      const msg = {
        id: `00000000-0000-4000-8000-00000000070${ticketMessages.length + 1}`,
        ticket_id: ticketId,
        author_id: makeUser(activeRole).id,
        author_name: makeUser(activeRole).display_name,
        is_internal_note: Boolean(body.is_internal_note),
        body: body.body,
        created_at: '2026-10-24T08:10:00Z',
      };
      ticketMessages.push(msg);
      ticket = { ...ticket, message_count: ticketMessages.length };
      return route.fulfill({ status: 201, json: msg });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  // Student submits ticket on /student/ho-tro
  await page.goto('/student/ho-tro');
  await expect(page.getByRole('heading', { name: 'Hỗ trợ & Yêu cầu' })).toBeVisible();
  await page.getByRole('button', { name: 'Tạo yêu cầu hỗ trợ' }).first().click();
  await page.getByLabel('Tiêu đề').fill('Chưa thấy cập nhật buổi học sau khi chuyển khoản');
  await page.getByLabel('Mô tả chi tiết').fill('Em đã chuyển khoản 3.200.000đ cách đây 15 phút.');
  await page.getByRole('button', { name: 'Gửi yêu cầu' }).click();
  await expect(page.getByText('TKT-AB12CD34').first()).toBeVisible();
  await expect(page.getByText(/Thời hạn phản hồi:/)).toBeVisible();
  await expect(page.getByText(/\bSLA:/)).toHaveCount(0);

  // Admin navigates to /admin/ho-tro and posts an internal note + public reply
  activeRole = 'admin';
  await page.goto('/admin/ho-tro');
  await expect(page.getByRole('heading', { name: 'Hỗ trợ & Ticket' })).toBeVisible();
  await page.getByText('TKT-AB12CD34').first().click();

  await page.getByRole('button', { name: 'Nhận xử lý' }).click();
  await expect(page.getByText('Lê Hoàng Nam').first()).toBeVisible();

  // Internal Note tab
  await page.getByRole('tab', { name: 'Ghi chú nội bộ' }).click();
  await page.getByLabel('Nội dung ghi chú nội bộ').fill('Đã đối chiếu giao dịch ngân hàng.');
  await page.getByRole('button', { name: 'Lưu ghi chú nội bộ' }).click();
  await expect(page.getByText('Đã đối chiếu giao dịch ngân hàng.')).toBeVisible();
  await expect(page.getByText('Ghi chú nội bộ').last()).toBeVisible();

  // Public Reply tab
  await page.getByRole('tab', { name: 'Trả lời người dùng' }).click();
  await page
    .getByLabel('Nội dung trả lời công khai')
    .fill('Hệ thống đã ghi nhận thanh toán của bạn.');
  await page.getByRole('button', { name: 'Gửi phản hồi' }).click();
  await expect(page.getByText('Hệ thống đã ghi nhận thanh toán của bạn.')).toBeVisible();

  // Admin without support permissions sees 403 forbidden
  adminPermissions = ['dashboard.view'];
  await page.goto('/admin/ho-tro');
  await expect(page.getByText('Không đủ quyền truy cập')).toBeVisible();
});
