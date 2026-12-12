import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { SqlClient } from '../../apps/api/src/shared/database/database';
import {
  DEFAULT_REFERRAL_REWARD_POLICY,
  resolveReferralRewardPolicy,
  rewardReferrerOnFirstPaymentInTx,
} from '../../apps/api/src/modules/billing/vouchers.service';
import { referralSummaryOutput } from '../../apps/api/src/modules/billing/billing.dto';
import {
  PublicCatalogController,
  publicPolicyOutput,
} from '../../apps/api/src/modules/academics/public-catalog.controller';
import { SchedulingController } from '../../apps/api/src/modules/scheduling/scheduling.controller';
import { lessonDetailOutput } from '../../apps/api/src/modules/scheduling/scheduling.dto';
import { TeacherCalendarService } from '../../apps/api/src/modules/scheduling/teacher-calendar.service';

function makeConfig(overrides: Record<string, string> = {}) {
  return new AppConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: 'https://test.example.invalid',
    DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/fluentduo_test',
    CSRF_SECRET: 'a'.repeat(64),
    ...overrides,
  });
}

test('resolveReferralRewardPolicy reads defaults and custom AppConfig overrides', () => {
  assert.deepEqual(resolveReferralRewardPolicy(undefined), DEFAULT_REFERRAL_REWARD_POLICY);

  const defaultCfg = makeConfig();
  assert.deepEqual(resolveReferralRewardPolicy(defaultCfg), {
    discount_vnd: 100_000,
    min_order_vnd: 200_000,
    valid_days: 90,
  });

  const customCfg = makeConfig({
    REFERRAL_REWARD_VND: '150000',
    REFERRAL_MIN_ORDER_VND: '500000',
    REFERRAL_VALID_DAYS: '45',
  });
  assert.deepEqual(resolveReferralRewardPolicy(customCfg), {
    discount_vnd: 150_000,
    min_order_vnd: 500_000,
    valid_days: 45,
  });
});

test('referralSummaryOutput validates reward_policy metadata strictly', () => {
  const valid = referralSummaryOutput.parse({
    code: 'FDREF123456',
    applied_referral_code: null,
    referral_count: 0,
    rewarded_count: 0,
    reward_policy: {
      discount_vnd: 150_000,
      min_order_vnd: 300_000,
      valid_days: 60,
    },
    rewards: [],
  });
  assert.equal(valid.reward_policy.discount_vnd, 150_000);

  assert.throws(() =>
    referralSummaryOutput.parse({
      code: 'FDREF123456',
      applied_referral_code: null,
      referral_count: 0,
      rewarded_count: 0,
      rewards: [],
    }),
  );
});

test('rewardReferrerOnFirstPaymentInTx uses dynamic referral policy for voucher insert and notification body', async () => {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const enrollmentId = randomUUID();
  const paymentId = randomUUID();
  const studentId = randomUUID();
  const referrerId = randomUUID();
  const pendingId = randomUUID();
  const orderId = randomUUID();
  const now = new Date('2026-12-01T10:00:00.000Z');

  const tx = {
    query: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      if (sql.includes('FROM payment_records')) {
        return { rows: [{ method: 'bank_transfer', amount_vnd: 1_200_000 }], rowCount: 1 };
      }
      if (sql.includes('FROM enrollments')) {
        return { rows: [{ student_id: studentId }], rowCount: 1 };
      }
      if (sql.includes('FROM referral_rewards')) {
        return { rows: [{ id: pendingId, referrer_student_id: referrerId }], rowCount: 1 };
      }
      if (sql.includes('FROM payment_orders')) {
        return { rows: [{ id: orderId }], rowCount: 1 };
      }
      if (sql.includes('FROM users')) {
        return { rows: [{ email: 'ref@example.invalid', display_name: 'Ref' }], rowCount: 1 };
      }
      if (sql.includes('FROM notification_preferences')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [{ id: randomUUID() }], rowCount: 1 };
    },
  } as unknown as SqlClient;

  await rewardReferrerOnFirstPaymentInTx(tx, {
    enrollmentId,
    paymentId,
    now,
    policy: {
      discount_vnd: 250_000,
      min_order_vnd: 600_000,
      valid_days: 30,
    },
  });

  const voucherInsert = queries.find((q) => q.sql.includes('INSERT INTO promo_vouchers'));
  assert.ok(voucherInsert, 'Expected promo_vouchers insert');
  assert.equal(voucherInsert.params[2], 250_000);
  assert.equal(voucherInsert.params[3], 600_000);
  const validUntil = voucherInsert.params[5] as Date;
  assert.equal(validUntil.getTime() - now.getTime(), 30 * 86_400_000);

  const notifInsert = queries.find((q) => q.sql.includes('INSERT INTO notifications'));
  assert.ok(notifInsert, 'Expected notifications insert');
  const joinedParams = notifInsert.params.map((p) => String(p)).join(' ');
  assert.match(joinedParams, /250\.000 VND/);
  assert.doesNotMatch(joinedParams, /100\.000 VND/);
});

test('PublicCatalogController.policy returns dynamic values from PlatformSettingsService and AppConfig', async () => {
  const fakeSettings = {
    getEffective: async () => ({
      min_advance_booking_hours: 4,
      max_booking_days: 45,
      refund_notice_hours: 24,
      reschedule_notice_hours: 18,
      max_student_reschedules: 3,
      noshow_grace_minutes: 10,
      overdue_reminder_hours: 2,
      overdue_escalation_hours: 24,
      allowed_meeting_hosts: ['classroom.fluentduo.vn', 'meet.google.com'],
      vietqr_bank_config: {},
    }),
  };
  const cfg = makeConfig({
    REFERRAL_REWARD_VND: '125000',
    REFERRAL_MIN_ORDER_VND: '400000',
    REFERRAL_VALID_DAYS: '60',
  });

  const controller = new PublicCatalogController({} as never, fakeSettings as never, cfg);
  const result = publicPolicyOutput.parse(await controller.policy());
  assert.equal(result.min_advance_booking_hours, 4);
  assert.equal(result.max_booking_days, 45);
  assert.equal(result.refund_notice_hours, 24);
  assert.equal(result.reschedule_notice_hours, 18);
  assert.equal(result.max_student_reschedules, 3);
  assert.equal(result.noshow_grace_minutes, 10);
  assert.deepEqual(result.allowed_meeting_hosts, ['classroom.fluentduo.vn', 'meet.google.com']);
  assert.equal(result.standard_lesson_duration_minutes, 60);
  assert.equal(result.referral_reward_vnd, 125_000);
  assert.equal(result.referral_min_order_vnd, 400_000);
  assert.equal(result.referral_valid_days, 60);
});

test('SchedulingController.limits returns live noshow_grace_minutes and scheduling policy fields', async () => {
  const fakeSettings = {
    getEffective: async () => ({
      min_advance_booking_hours: 3,
      max_booking_days: 14,
      refund_notice_hours: 18,
      reschedule_notice_hours: 10,
      max_student_reschedules: 4,
      noshow_grace_minutes: 25,
      overdue_reminder_hours: 2,
      overdue_escalation_hours: 24,
      allowed_meeting_hosts: ['classroom.fluentduo.vn'],
      vietqr_bank_config: {},
    }),
  };
  const controller = new SchedulingController(
    new Clock(),
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    undefined,
    undefined,
    fakeSettings as never,
  );
  const limits = await controller.limits();
  assert.equal(limits.min_advance_booking_hours, 3);
  assert.equal(limits.max_booking_days, 14);
  assert.equal(limits.refund_notice_hours, 18);
  assert.equal(limits.reschedule_notice_hours, 10);
  assert.equal(limits.max_student_reschedules, 4);
  assert.equal(limits.noshow_grace_minutes, 25);
  assert.deepEqual(limits.allowed_meeting_hosts, ['classroom.fluentduo.vn']);
  assert.equal(limits.max_range_ms, 14 * 86_400_000);
});

test('lessonDetailOutput accepts dynamic actions.noshow_grace_minutes and refund_notice_hours', () => {
  const id = randomUUID();
  const parsed = lessonDetailOutput.parse({
    id,
    enrollment_id: randomUUID(),
    student_id: randomUUID(),
    teacher_id: randomUUID(),
    availability_id: randomUUID(),
    lesson_kind: 'regular',
    starts_at: '2026-12-10T10:00:00.000Z',
    ends_at: '2026-12-10T11:00:00.000Z',
    duration_minutes: 60,
    status: 'scheduled',
    meeting_url: null,
    reschedule_count: 0,
    rescheduled_from_id: null,
    series_id: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: '2026-12-01T00:00:00.000Z',
    has_notes: false,
    actions: {
      cancellation: 'release',
      can_reschedule: true,
      reschedule_block: null,
      reschedule_limit: 3,
      reschedule_notice_hours: 18,
      refund_notice_hours: 24,
      noshow_grace_minutes: 25,
      reschedule_teacher_id: null,
      can_edit_meeting: false,
      reason_max_length: 1000,
      earliest_slot: '2026-12-01T02:00:00.000Z',
      latest_slot: '2026-12-31T00:00:00.000Z',
    },
  });
  assert.equal(parsed.actions.noshow_grace_minutes, 25);
  assert.equal(parsed.actions.refund_notice_hours, 24);
});

test('TeacherCalendarService.connectUrl rejects missing Google OAuth credentials in production instead of returning sandbox', async () => {
  const teacherId = randomUUID();
  const fakeDb = {
    query: async () => ({
      rows: [{ id: teacherId, email: 'teacher@example.invalid', status: 'active' }],
      rowCount: 1,
    }),
  };
  const prodConfig = makeConfig({
    NODE_ENV: 'production',
    TRUST_PROXY_HOPS: '1',
    BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
    BILLING_WEBHOOK_SECRET: 's'.repeat(32),
    AI_EXECUTION_MODE: 'disabled',
  });
  const service = new TeacherCalendarService(fakeDb as never, new Clock(), prodConfig);

  await assert.rejects(
    () =>
      service.connectUrl({
        id: teacherId,
        roles: ['teacher'],
        permissions: [],
        display_name: 'GV',
        email: 'teacher@example.invalid',
        must_change_password: false,
        session_id: randomUUID(),
        csrf_token_hash: 'h',
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 503 && err.code === 'GOOGLE_OAUTH_NOT_CONFIGURED',
  );
});
