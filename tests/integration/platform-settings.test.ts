import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { SYSTEM_ROLE_IDS } from '../../apps/api/src/shared/authorization/permissions';
import { objectBody, testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function resetPlatformSettingsToDefaults() {
  const defaults: Array<[string, unknown]> = [
    ['min_advance_booking_hours', 2],
    ['max_booking_days', 30],
    ['refund_notice_hours', 12],
    ['reschedule_notice_hours', 12],
    ['max_student_reschedules', 2],
    ['noshow_grace_minutes', 15],
    ['overdue_reminder_hours', 2],
    ['overdue_escalation_hours', 24],
    ['allowed_meeting_hosts', ['meet.google.com', 'zoom.us']],
    ['vietqr_bank_config', {}],
  ];
  for (const [key, value] of defaults) {
    await ctx.fixtures.query(
      `UPDATE platform_settings
       SET value_json = $2::jsonb, updated_by = NULL, version = 1
       WHERE key = $1`,
      [key, JSON.stringify(value)],
    );
  }
}

test('platform settings: RBAC, optimistic version conflict, live scheduling policy, meeting hosts, and VietQR config', async () => {
  try {
    ctx.clock.instant = new Date('2026-10-01T00:00:00Z');
    const adminActor = await ctx.actor('admin');
    const teacherActor = await ctx.actor('teacher');
    const studentActor = await ctx.actor('student');
    const viewerOnlyAdmin = await ctx.actor('admin');
    viewerOnlyAdmin.permissions = ['dashboard.view'];
    await ctx.fixtures.query('DELETE FROM user_admin_roles WHERE user_id = $1', [
      viewerOnlyAdmin.id,
    ]);
    await ctx.fixtures.query(`INSERT INTO user_admin_roles (user_id, role_id) VALUES ($1, $2)`, [
      viewerOnlyAdmin.id,
      SYSTEM_ROLE_IDS.auditor,
    ]);

    const admin = await ctx.client(adminActor);
    const teacher = await ctx.client(teacherActor);
    const student = await ctx.client(studentActor);
    const auditor = await ctx.client(viewerOnlyAdmin);

    assert.equal((await teacher.request('GET', '/api/v1/admin/platform-settings')).status, 403);
    assert.equal((await auditor.request('GET', '/api/v1/admin/platform-settings')).status, 403);

    const initialRes = await admin.request('GET', '/api/v1/admin/platform-settings');
    assert.equal(initialRes.status, 200, JSON.stringify(initialRes.body));
    const initialBody = objectBody(initialRes.body) as {
      items: Array<{ key: string; value_json: unknown; version: number }>;
    };
    assert.equal(initialBody.items.length, 10);
    const refundSetting = initialBody.items.find((item) => item.key === 'refund_notice_hours');
    assert.ok(refundSetting);
    assert.equal(refundSetting.value_json, 12);

    // Version conflict returns 409
    const conflictRes = await admin.request('PUT', '/api/v1/admin/platform-settings', {
      items: [
        {
          key: 'refund_notice_hours',
          value_json: 24,
          version: refundSetting.version + 99,
        },
      ],
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(objectBody(conflictRes.body).code, 'VERSION_CONFLICT');

    // Setup enrollment, paid credits, and two lessons 18h in the future
    const course = await ctx.app.get(AcademicsService).createCourse(adminActor, {
      code: 'PS-' + randomUUID().slice(0, 6),
      title: 'Platform Settings Course',
      package_units: 10,
      price_vnd: 1_000_000,
      onboarding_policy: 'flexible',
    });
    const enrollment = await ctx.app.get(AcademicsService).createEnrollment(adminActor, {
      student_id: studentActor.id,
      mentor_id: teacherActor.id,
      course_id: course.id,
    });
    const pay = await ctx.app.get(BillingService).create(
      adminActor,
      {
        enrollment_id: enrollment.id,
        amount_vnd: 1_000_000,
        credit_units: 10,
        method: 'cash',
        reference: 'PS-' + randomUUID().slice(0, 8),
      },
      randomUUID(),
    );
    await ctx.app
      .get(BillingService)
      .action(adminActor, valueId(pay.body), { version: 1, reason: 'ok' }, 'confirm', randomUUID());

    const avail = ctx.app.get(AvailabilityService);
    const slot1 = await avail.create(teacherActor, {
      teacher_id: teacherActor.id,
      starts_at: '2026-10-01T18:00:00Z',
      ends_at: '2026-10-01T19:00:00Z',
    });
    const slot2 = await avail.create(teacherActor, {
      teacher_id: teacherActor.id,
      starts_at: '2026-10-01T19:00:00Z',
      ends_at: '2026-10-01T20:00:00Z',
    });

    const book1 = await student.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollment.id,
        availability_id: slot1.id,
        starts_at: '2026-10-01T18:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(book1.status, 201);
    const lesson1Id = valueId(book1.body);

    const book2 = await student.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollment.id,
        availability_id: slot2.id,
        starts_at: '2026-10-01T19:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(book2.status, 201);
    const lesson2Id = valueId(book2.body);

    // At refund_notice_hours = 12, cancelling 18h ahead is refundable without late confirmation
    const cancel1 = await student.request(
      'POST',
      `/api/v1/lessons/${lesson1Id}/cancellations`,
      { version: 1, reason: 'Before policy change', accept_late_charge: false },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(cancel1.status, 200, JSON.stringify(cancel1.body));

    // Change refund_notice_hours from 12 -> 24 via API without restarting
    const updateRes = await admin.request('PUT', '/api/v1/admin/platform-settings', {
      items: [
        {
          key: 'refund_notice_hours',
          value_json: 24,
          version: refundSetting.version,
        },
      ],
    });
    assert.equal(updateRes.status, 200, JSON.stringify(updateRes.body));
    const updatedItems = (
      objectBody(updateRes.body) as {
        items: Array<{ key: string; value_json: unknown; version: number }>;
      }
    ).items;
    const updatedRefund = updatedItems.find((item) => item.key === 'refund_notice_hours');
    assert.equal(updatedRefund?.value_json, 24);
    assert.equal(updatedRefund?.version, refundSetting.version + 1);

    // Immediately without restart: cancelling lesson2 (19h ahead < 24h) requires policy confirmation
    const cancel2Blocked = await student.request(
      'POST',
      `/api/v1/lessons/${lesson2Id}/cancellations`,
      { version: 1, reason: 'After policy change', accept_late_charge: false },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(cancel2Blocked.status, 409, JSON.stringify(cancel2Blocked.body));
    assert.equal(objectBody(cancel2Blocked.body).code, 'POLICY_CONFIRMATION_REQUIRED');

    // Confirming late charge succeeds
    const cancel2Late = await student.request(
      'POST',
      `/api/v1/lessons/${lesson2Id}/cancellations`,
      { version: 1, reason: 'Accept late charge', accept_late_charge: true },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(cancel2Late.status, 200, JSON.stringify(cancel2Late.body));

    // Update allowed_meeting_hosts & vietqr_bank_config
    const hostsSetting = updatedItems.find((item) => item.key === 'allowed_meeting_hosts');
    const vietqrSetting = updatedItems.find((item) => item.key === 'vietqr_bank_config');
    assert.ok(hostsSetting && vietqrSetting);

    const updateHostAndBank = await admin.request('PUT', '/api/v1/admin/platform-settings', {
      items: [
        {
          key: 'allowed_meeting_hosts',
          value_json: ['meet.google.com', 'zoom.us', 'custom.meet.example'],
          version: hostsSetting.version,
        },
        {
          key: 'vietqr_bank_config',
          value_json: {
            bank_bin: '970436',
            bank_account: '1122334455',
            bank_account_name: 'CUSTOM CENTER',
          },
          version: vietqrSetting.version,
        },
      ],
    });
    assert.equal(updateHostAndBank.status, 200, JSON.stringify(updateHostAndBank.body));

    const teacherProfileRes = await teacher.request('PATCH', '/api/v1/teachers/me/profile', {
      version: 1,
      default_meeting_url: 'https://custom.meet.example/room-42',
    });
    assert.equal(teacherProfileRes.status, 200, JSON.stringify(teacherProfileRes.body));

    const orderRes = await student.request(
      'POST',
      '/api/v1/payment-orders',
      { enrollment_id: enrollment.id, credit_units: 4 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(orderRes.status, 201, JSON.stringify(orderRes.body));
    const orderBody = objectBody(orderRes.body);
    assert.equal(orderBody.bank_bin, '970436');
    assert.equal(orderBody.account_number, '1122334455');
    assert.equal(orderBody.account_name, 'CUSTOM CENTER');
  } finally {
    await resetPlatformSettingsToDefaults();
  }
});
