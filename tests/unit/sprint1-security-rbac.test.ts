import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DashboardService } from '../../apps/api/src/modules/admin/dashboard.service';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import {
  ADMIN_PERMISSIONS,
  type AdminPermission,
} from '../../apps/api/src/shared/authorization/permissions';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import type { Database, Transaction } from '../../apps/api/src/shared/database/database';

class FixedClock extends Clock {
  constructor(private readonly instant: Date) {
    super();
  }
  override now(): Date {
    return new Date(this.instant);
  }
}

function makeAdminActor(permissions: readonly AdminPermission[]): Actor {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    roles: ['admin'],
    permissions: [...permissions],
    display_name: 'Scoped Admin',
    email: 'scoped-admin@example.invalid',
    must_change_password: false,
    session_id: '22222222-2222-4222-8222-222222222222',
    csrf_token_hash: '0'.repeat(64),
  };
}

function makeRawDashboardRow() {
  const id1 = '33333333-3333-4333-8333-333333333331';
  const id2 = '33333333-3333-4333-8333-333333333332';
  const id3 = '33333333-3333-4333-8333-333333333333';
  const id4 = '33333333-3333-4333-8333-333333333334';
  return {
    counts: {
      active_students: 12,
      active_teachers: 4,
      active_enrollments: 15,
      active_courses: 3,
    },
    receipts: { amount_vnd: 9_600_000, count: 4 },
    refunds: { amount_vnd: 1_200_000, count: 1 },
    previous_period: {
      from: '2026-10-23',
      to: '2026-10-23',
      receipts: { amount_vnd: 4_800_000, count: 2 },
      refunds: { amount_vnd: 600_000, count: 1 },
    },
    lessons_summary: { completed: 5, scheduled: 3, no_show: 1, cancelled: 2 },
    series: [
      {
        date: '2026-10-24',
        receipts_vnd: 9_600_000,
        refunds_vnd: 1_200_000,
        lessons_completed: 5,
        lessons_scheduled: 3,
        lessons_no_show: 1,
      },
    ],
    bank_exceptions: 2,
    pending_refunds: {
      count: 1,
      items: [
        {
          id: id1,
          enrollment_id: id2,
          student_name: 'Student Refund',
          amount_vnd: 600_000,
          status: 'pending' as const,
          created_at: '2026-10-24T01:00:00.000Z',
        },
      ],
    },
    lessons_today: {
      count: 1,
      items: [
        {
          id: id3,
          enrollment_id: id2,
          student_name: 'Student Lesson',
          teacher_name: 'Teacher One',
          starts_at: '2026-10-24T02:00:00.000Z',
          ends_at: '2026-10-24T03:00:00.000Z',
          status: 'scheduled' as const,
        },
      ],
    },
    pending_payments: {
      count: 1,
      items: [
        {
          id: id4,
          enrollment_id: id2,
          student_name: 'Student Payment',
          amount_vnd: 2_400_000,
          created_at: '2026-10-24T01:30:00.000Z',
        },
      ],
    },
    admissions: { pending: 3, needs_information: 2 },
    overdue_lessons: {
      count: 1,
      items: [
        {
          id: id3,
          enrollment_id: id2,
          student_name: 'Student Lesson',
          teacher_name: 'Teacher One',
          starts_at: '2026-10-24T02:00:00.000Z',
          ends_at: '2026-10-24T03:00:00.000Z',
          status: 'scheduled' as const,
        },
      ],
    },
    low_credits: {
      count: 1,
      items: [
        {
          enrollment_id: id2,
          student_name: 'Student Low',
          course_title: 'IELTS Core',
          available: 1,
          reserved: 1,
        },
      ],
    },
  };
}

function makeDashboardService(dbPermissions: readonly AdminPermission[]) {
  const raw = makeRawDashboardRow();
  const tx = {
    query: async (sql: string) => {
      if (sql.includes('FOR SHARE OF u, r')) {
        return {
          rows: dbPermissions.map((permission) => ({
            id: '11111111-1111-4111-8111-111111111111',
            permission,
          })),
          rowCount: dbPermissions.length,
        };
      }
      return { rows: [{ data: structuredClone(raw) }], rowCount: 1 };
    },
  } as unknown as Transaction;
  const db = {
    transaction: async <T>(work: (client: Transaction) => Promise<T>) => work(tx),
  } as unknown as Database;
  return new DashboardService(db, new FixedClock(new Date('2026-10-24T05:00:00.000Z')));
}

test('F1.1: DashboardService redacts billing metrics when actor lacks billing.view', async () => {
  const perms: AdminPermission[] = ['dashboard.view', 'scheduling.view', 'admissions.view'];
  const svc = makeDashboardService(perms);
  const res = await svc.overview(makeAdminActor(perms), {
    from: '2026-10-24',
    to: '2026-10-24',
  });

  assert.deepEqual(res.receipts, { amount_vnd: 0, count: 0 });
  assert.deepEqual(res.refunds, { amount_vnd: 0, count: 0 });
  assert.deepEqual(res.previous_period, {
    from: '2026-10-23',
    to: '2026-10-23',
    receipts: { amount_vnd: 0, count: 0 },
    refunds: { amount_vnd: 0, count: 0 },
  });
  assert.equal(res.bank_exceptions, 0);
  assert.deepEqual(res.pending_refunds, { count: 0, items: [] });
  assert.deepEqual(res.pending_payments, { count: 0, items: [] });
  assert.deepEqual(res.low_credits, { count: 0, items: [] });
  assert.equal(res.series[0]?.receipts_vnd, 0);
  assert.equal(res.series[0]?.refunds_vnd, 0);

  // Non-billing sections remain visible
  assert.equal(res.lessons_today.count, 1);
  assert.equal(res.overdue_lessons.count, 1);
  assert.equal(res.lessons_summary.completed, 5);
  assert.equal(res.series[0]?.lessons_completed, 5);
  assert.deepEqual(res.admissions, { pending: 3, needs_information: 2 });
  assert.deepEqual(res.visible_sections, {
    billing: false,
    scheduling: true,
    admissions: true,
  });
});

test('F1.1: DashboardService redacts scheduling and admissions metrics when actor lacks those permissions', async () => {
  const perms: AdminPermission[] = ['dashboard.view', 'billing.view'];
  const svc = makeDashboardService(perms);
  const res = await svc.overview(makeAdminActor(perms), {
    from: '2026-10-24',
    to: '2026-10-24',
  });

  // Billing remains visible
  assert.deepEqual(res.receipts, { amount_vnd: 9_600_000, count: 4 });
  assert.deepEqual(res.refunds, { amount_vnd: 1_200_000, count: 1 });
  assert.equal(res.bank_exceptions, 2);
  assert.equal(res.pending_payments.count, 1);
  assert.equal(res.pending_refunds.count, 1);
  assert.equal(res.low_credits.count, 1);
  assert.equal(res.series[0]?.receipts_vnd, 9_600_000);
  assert.equal(res.series[0]?.refunds_vnd, 1_200_000);

  // Scheduling & admissions redacted
  assert.deepEqual(res.lessons_today, { count: 0, items: [] });
  assert.deepEqual(res.overdue_lessons, { count: 0, items: [] });
  assert.deepEqual(res.lessons_summary, { completed: 0, scheduled: 0, no_show: 0, cancelled: 0 });
  assert.equal(res.series[0]?.lessons_completed, 0);
  assert.equal(res.series[0]?.lessons_scheduled, 0);
  assert.equal(res.series[0]?.lessons_no_show, 0);
  assert.deepEqual(res.admissions, { pending: 0, needs_information: 0 });
  assert.deepEqual(res.visible_sections, {
    billing: true,
    scheduling: false,
    admissions: false,
  });
});

test('F1.1: DashboardService preserves all metrics for super_admin', async () => {
  const svc = makeDashboardService(ADMIN_PERMISSIONS);
  const res = await svc.overview(makeAdminActor(ADMIN_PERMISSIONS), {
    from: '2026-10-24',
    to: '2026-10-24',
  });

  assert.equal(res.receipts.amount_vnd, 9_600_000);
  assert.equal(res.lessons_today.count, 1);
  assert.deepEqual(res.admissions, { pending: 3, needs_information: 2 });
  assert.deepEqual(res.visible_sections, {
    billing: true,
    scheduling: true,
    admissions: true,
  });
});
