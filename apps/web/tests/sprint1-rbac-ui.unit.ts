import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import type { User } from '../src/api';
import { AdminPermissionsProvider, type AdminPermission } from '../src/admin/admin-permissions';
import { AdminProfilePage } from '../src/admin/admin-profile';
import { DashboardKpiStrip } from '../src/admin/dashboard-kpi-strip';
import { DashboardWorkQueue } from '../src/admin/dashboard-work-queue';
import type { DashboardData } from '../src/admin/dashboard-utils';

function makeUser(permissions: readonly AdminPermission[]): User {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'admin@example.invalid',
    display_name: 'Admin Scoped',
    roles: ['admin'],
    permissions: [...permissions],
    admin_roles: [],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-10-01T00:00:00.000Z',
  };
}

function makeDashboardData(overrides: Partial<DashboardData> = {}): DashboardData {
  const overdueTodayLesson = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    student_name: 'Minh An',
    teacher_name: 'Cô Lan',
    starts_at: '2026-10-24T01:00:00.000Z',
    ends_at: '2026-10-24T02:00:00.000Z',
    status: 'scheduled' as const,
  };
  const upcomingTodayLesson = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    student_name: 'Gia Huy',
    teacher_name: 'Thầy Nam',
    starts_at: '2026-10-24T08:00:00.000Z',
    ends_at: '2026-10-24T09:00:00.000Z',
    status: 'scheduled' as const,
  };
  return {
    as_of: '2026-10-24T05:00:00.000Z',
    today: '2026-10-24',
    from: '2026-10-24',
    to: '2026-10-24',
    from_instant: '2026-10-23T17:00:00.000Z',
    to_exclusive: '2026-10-24T17:00:00.000Z',
    counts: {
      active_students: 10,
      active_teachers: 3,
      active_enrollments: 12,
      active_courses: 4,
    },
    receipts: { amount_vnd: 5_000_000, count: 2 },
    refunds: { amount_vnd: 500_000, count: 1 },
    previous_period: {
      from: '2026-10-23',
      to: '2026-10-23',
      receipts: { amount_vnd: 2_500_000, count: 1 },
      refunds: { amount_vnd: 0, count: 0 },
    },
    lessons_summary: { completed: 2, scheduled: 2, no_show: 0, cancelled: 0 },
    series: [
      {
        date: '2026-10-24',
        receipts_vnd: 5_000_000,
        refunds_vnd: 500_000,
        lessons_completed: 2,
        lessons_scheduled: 2,
        lessons_no_show: 0,
      },
    ],
    bank_exceptions: 1,
    pending_refunds: {
      count: 1,
      items: [
        {
          id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
          enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          student_name: 'Minh An',
          amount_vnd: 500_000,
          status: 'pending',
          created_at: '2026-10-24T01:00:00.000Z',
        },
      ],
    },
    lessons_today: {
      count: 2,
      items: [overdueTodayLesson, upcomingTodayLesson],
    },
    pending_payments: {
      count: 1,
      items: [
        {
          id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
          enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          student_name: 'Minh An',
          amount_vnd: 2_000_000,
          created_at: '2026-10-24T01:30:00.000Z',
        },
      ],
    },
    admissions: { pending: 2, needs_information: 1 },
    overdue_lessons: {
      count: 1,
      items: [overdueTodayLesson],
    },
    low_credits: {
      count: 1,
      items: [
        {
          enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          student_name: 'Minh An',
          course_title: 'IELTS Core',
          available: 1,
          reserved: 0,
        },
      ],
    },
    ...overrides,
  };
}

function renderWithAdmin(user: User, element: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(AdminPermissionsProvider, { user, children: element }),
    ),
  );
}

test('F1.1 UI: DashboardKpiStrip hides billing KPI cards when actor lacks billing.view', () => {
  const academicUser = makeUser(['dashboard.view', 'scheduling.view', 'admissions.view']);
  const html = renderWithAdmin(
    academicUser,
    createElement(DashboardKpiStrip, { data: makeDashboardData() }),
  );
  assert.doesNotMatch(html, /Tiền đã thu/);
  assert.doesNotMatch(html, /Tiền đã hoàn/);
  assert.match(html, /Học viên hoạt động/);

  const superAdmin = makeUser([
    'dashboard.view',
    'billing.view',
    'scheduling.view',
    'admissions.view',
  ]);
  const fullHtml = renderWithAdmin(
    superAdmin,
    createElement(DashboardKpiStrip, { data: makeDashboardData() }),
  );
  assert.match(fullHtml, /Tiền đã thu/);
  assert.match(fullHtml, /Tiền đã hoàn/);
});

test('F1.1 UI: DashboardWorkQueue does not double-count today overdue lessons and hides unauthorized tabs', () => {
  const superAdmin = makeUser([
    'dashboard.view',
    'billing.view',
    'scheduling.view',
    'admissions.view',
  ]);
  const html = renderWithAdmin(
    superAdmin,
    createElement(DashboardWorkQueue, { data: makeDashboardData() }),
  );
  // 1 overdue lesson that is also in lessons_today + 1 upcoming lesson today = 2 unique lessons (NOT 3!)
  assert.match(html, /Buổi học \(2\)/);

  const schedulingOnlyAdmin = makeUser(['dashboard.view', 'scheduling.view']);
  const scopedHtml = renderWithAdmin(
    schedulingOnlyAdmin,
    createElement(DashboardWorkQueue, { data: makeDashboardData() }),
  );
  assert.match(scopedHtml, /Buổi học \(2\)/);
  assert.doesNotMatch(scopedHtml, /Thanh toán \(/);
  assert.doesNotMatch(scopedHtml, /Hoàn tiền \(/);
  assert.doesNotMatch(scopedHtml, /Ít buổi \(/);
});

test('F1.1 UI: AdminProfilePage gates /admin/tac-vu-ai/cau-hinh link behind ai.settings.manage', () => {
  const withoutAiSettings = makeUser(['dashboard.view', 'users.view']);
  const restrictedHtml = renderWithAdmin(
    withoutAiSettings,
    createElement(AdminProfilePage, { user: withoutAiSettings }),
  );
  assert.doesNotMatch(restrictedHtml, /\/admin\/tac-vu-ai\/cau-hinh/);
  assert.doesNotMatch(restrictedHtml, /Cấu hình AI/);

  const withAiSettings = makeUser(['dashboard.view', 'ai.settings.manage']);
  const allowedHtml = renderWithAdmin(
    withAiSettings,
    createElement(AdminProfilePage, { user: withAiSettings }),
  );
  assert.match(allowedHtml, /\/admin\/tac-vu-ai\/cau-hinh/);
  assert.match(allowedHtml, /Cấu hình AI/);
});
