import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', shortCircuit: true, source: '' };
    }
    return nextLoad(url, context);
  },
});

import { formatRolePermissionCount, superAdminLockNotice } from '../src/admin/admin-roles';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_LABELS,
  formatAuditAction,
  formatAuditEntity,
} from '../src/admin/audit-labels';
import { buildPendingQueueBreakdown } from '../src/admin/dashboard-kpi-strip';
import type { DashboardData } from '../src/admin/dashboard-utils';

const { buildAcademicSubnavHref, AdminAcademicSubnav, resolveSubnavEnrollmentId } =
  await import('../src/admin-academics');

function makeQueueData(overrides: Partial<DashboardData> = {}): DashboardData {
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
    receipts: { amount_vnd: 0, count: 0 },
    refunds: { amount_vnd: 0, count: 0 },
    bank_exceptions: 0,
    pending_refunds: { count: 0, items: [] },
    lessons_today: { count: 0, items: [] },
    pending_payments: { count: 0, items: [] },
    admissions: { pending: 0, needs_information: 0 },
    overdue_lessons: { count: 0, items: [] },
    low_credits: { count: 0, items: [] },
    ...overrides,
  };
}

test('BUG-01: buildPendingQueueBreakdown includes overdue lessons for super_admin and keeps sum aligned', () => {
  const data = makeQueueData({
    overdue_lessons: {
      count: 2,
      items: [],
    },
  });

  const superAdminBreakdown = buildPendingQueueBreakdown(data, {
    billing: true,
    admissions: true,
    scheduling: true,
  });

  assert.equal(superAdminBreakdown.total, 2);
  assert.ok(
    superAdminBreakdown.parts.includes('2 buổi quá hạn'),
    `Expected parts to include "2 buổi quá hạn", got: ${JSON.stringify(superAdminBreakdown.parts)}`,
  );
  const sumOfParts = superAdminBreakdown.parts.reduce((acc, part) => {
    const match = /^(\d+)/.exec(part);
    return acc + (match ? Number(match[1]) : 0);
  }, 0);
  assert.equal(sumOfParts, superAdminBreakdown.total);

  const withoutScheduling = buildPendingQueueBreakdown(
    makeQueueData({
      overdue_lessons: { count: 2, items: [] },
      pending_payments: { count: 1, items: [] },
    }),
    {
      billing: true,
      admissions: true,
      scheduling: false,
    },
  );
  assert.equal(withoutScheduling.total, 1);
  assert.ok(withoutScheduling.parts.includes('1 thu'));
  assert.ok(!withoutScheduling.parts.some((part) => part.includes('buổi quá hạn')));
});

test('BUG-07: role permission count and super_admin lock notice use dynamic totalCount', () => {
  assert.equal(formatRolePermissionCount(23, 23), '23/23');
  assert.equal(formatRolePermissionCount(3, 23), '3/23');

  const notice = superAdminLockNotice(23);
  assert.match(notice, /23 quyền/);
  assert.doesNotMatch(notice, /18/);
});

test('BUG-13a: formatAuditEntity and formatAuditAction cover backend audit entities and actions', () => {
  const expectedEntities: Record<string, string> = {
    availability: 'Khung giờ rảnh',
    support_ticket: 'Yêu cầu hỗ trợ',
    exam_attempt: 'Bài thi',
    teacher_profile: 'Hồ sơ giáo viên',
    enrollment_request: 'Yêu cầu ghi danh',
    admin_broadcast: 'Thông báo hàng loạt',
    platform_settings: 'Cấu hình vận hành',
    admin_role: 'Vai trò quản trị',
    lesson_dispute: 'Khiếu nại buổi học',
    substitute_request: 'Yêu cầu dạy thay',
    payroll_run: 'Kỳ lương giảng viên',
    email_outbox: 'Hàng đợi email',
    enrollment_change_request: 'Yêu cầu điều chỉnh hồ sơ học',
  };

  for (const [key, expected] of Object.entries(expectedEntities)) {
    assert.equal(formatAuditEntity(key), expected, `Entity mismatch for ${key}`);
    assert.ok(key in AUDIT_ENTITY_LABELS, `Missing ${key} in AUDIT_ENTITY_LABELS`);
  }

  const expectedActions: Record<string, string> = {
    'auth.session_created': 'Đăng nhập',
    'auth.session_revoked': 'Thu hồi phiên đăng nhập',
    'auth.sessions_revoked_others': 'Đăng xuất thiết bị khác',
    'support_ticket.created': 'Tạo yêu cầu hỗ trợ',
    'lesson_note.updated': 'Cập nhật ghi chú buổi học',
    'lesson.overdue_escalated': 'Cảnh báo buổi học quá hạn',
    'exam.attempt_submitted': 'Nộp bài thi',
    'admin_broadcast.sent': 'Gửi thông báo hàng loạt',
    'platform_settings.updated': 'Cập nhật cấu hình vận hành',
    'teacher_profile.approved': 'Duyệt hồ sơ giáo viên',
    'enrollment_request.self_confirmed': 'Học viên tự xác nhận ghi danh',
    'refund.requested': 'Gửi yêu cầu hoàn tiền',
    'payroll_run.created': 'Tạo kỳ lương giảng viên',
    'substitute_request.approved': 'Duyệt yêu cầu dạy thay',
  };

  for (const [key, expected] of Object.entries(expectedActions)) {
    assert.equal(formatAuditAction(key), expected, `Action mismatch for ${key}`);
    assert.ok(key in AUDIT_ACTION_LABELS, `Missing ${key} in AUDIT_ACTION_LABELS`);
  }
});

test('BUG-14: buildAcademicSubnavHref and AdminAcademicSubnav preserve active enrollment ID', () => {
  const enrollmentId = 'd608953c-1111-4111-8111-111111111111';

  assert.equal(
    buildAcademicSubnavHref('/admin/danh-gia', enrollmentId),
    `/admin/danh-gia?ho-so=${enrollmentId}`,
  );
  assert.equal(buildAcademicSubnavHref('/admin/danh-gia', null), '/admin/danh-gia');
  assert.equal(buildAcademicSubnavHref('/admin/danh-gia', ''), '/admin/danh-gia');

  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/admin/lo-trinh'] },
      createElement(AdminAcademicSubnav, { enrollmentId }),
    ),
  );

  assert.match(html, new RegExp(`/admin/lo-trinh\\?ho-so=${enrollmentId}`));
  assert.match(html, new RegExp(`/admin/danh-gia\\?ho-so=${enrollmentId}`));
  assert.match(html, new RegExp(`/admin/bai-tap\\?ho-so=${enrollmentId}`));
  assert.match(html, new RegExp(`/admin/tien-bo\\?ho-so=${enrollmentId}`));
  assert.match(html, new RegExp(`/admin/lich-su\\?ho-so=${enrollmentId}`));
  assert.match(html, /href="\/admin\/thang-danh-gia"/);
  assert.doesNotMatch(html, /thang-danh-gia\?ho-so=/);
});

test('PR-46: resolveSubnavEnrollmentId falls back to ?ho-so= query param when enrollment is null and admin routes use it', () => {
  assert.equal(typeof resolveSubnavEnrollmentId, 'function');
  const fromQuery = 'd608953c-2222-4222-8222-222222222222';
  const fromResolved = 'd608953c-3333-4333-8333-333333333333';

  assert.equal(resolveSubnavEnrollmentId(fromResolved, fromQuery), fromResolved);
  assert.equal(resolveSubnavEnrollmentId(null, fromQuery), fromQuery);
  assert.equal(resolveSubnavEnrollmentId(undefined, ` ${fromQuery} `), fromQuery);
  assert.equal(resolveSubnavEnrollmentId(null, '   '), null);
  assert.equal(resolveSubnavEnrollmentId(null, null), null);

  const adminSrc = readFileSync(
    path.resolve(import.meta.dirname, '..', 'src', 'admin.tsx'),
    'utf8',
  );
  assert.match(adminSrc, /path="lich-su"[\s\S]*?AdminSectionAcademicSubnav/);
  assert.match(adminSrc, /path="tien-bo"[\s\S]*?AdminSectionAcademicSubnav/);
});
