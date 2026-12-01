import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  computeOutboxBackoffMs,
  EmailOutboxService,
  OUTBOX_BACKOFF_MS,
  OUTBOX_MAX_ATTEMPTS,
} from '../../apps/api/src/modules/notifications/email-outbox.service';
import type {
  EmailOutboxRow,
  NotificationPreferencesRow,
  OutboxEmailCategory,
} from '../../apps/api/src/modules/notifications/infrastructure/email-outbox.repository';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Pagination } from '../../apps/api/src/shared/database/pagination';

class MutableClock extends Clock {
  instant = new Date('2026-11-01T00:00:00.000Z');
  override now(): Date {
    return new Date(this.instant.getTime());
  }
}

function makeConfig() {
  return new AppConfig({
    NODE_ENV: 'test',
    APP_HOST: '127.0.0.1',
    APP_ORIGIN: 'https://127.0.0.1:8443',
    DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/test',
    CSRF_SECRET: randomUUID() + randomUUID(),
    SIGNUP_EMAIL_TRANSPORT: 'resend',
    SIGNUP_EMAIL_FROM: 'noreply@example.invalid',
    SIGNUP_EMAIL_API_KEY: 'test-resend-dummy-key-1234',
  });
}

test('computeOutboxBackoffMs follows 1m, 5m, 15m, 1h, 4h schedule', () => {
  assert.deepEqual(OUTBOX_BACKOFF_MS, [
    60_000,
    5 * 60_000,
    15 * 60_000,
    60 * 60_000,
    4 * 60 * 60_000,
  ]);
  assert.equal(OUTBOX_MAX_ATTEMPTS, 5);
  assert.equal(computeOutboxBackoffMs(1), 60_000);
  assert.equal(computeOutboxBackoffMs(2), 300_000);
  assert.equal(computeOutboxBackoffMs(3), 900_000);
  assert.equal(computeOutboxBackoffMs(4), 3_600_000);
  assert.equal(computeOutboxBackoffMs(5), 14_400_000);
  assert.equal(computeOutboxBackoffMs(9), 14_400_000);
});

test('EmailOutboxService.enqueue respects notification_preferences when bypassPrefs=false and bypasses when true', async () => {
  const clock = new MutableClock();
  const config = makeConfig();
  const userId = randomUUID();
  const prefs = new Map<string, NotificationPreferencesRow>([
    [
      userId,
      {
        user_id: userId,
        email_booking_enabled: false,
        email_billing_enabled: true,
        email_learning_enabled: true,
        email_marketing_enabled: false,
        version: 1,
        updated_at: clock.now(),
      },
    ],
  ]);
  const inserted: Array<{ dedupeKey: string | null; templateKey: string }> = [];

  const fakeRepo = {
    isCategoryEnabled: async (
      _sql: unknown,
      uid: string,
      category: OutboxEmailCategory,
    ): Promise<boolean> => {
      const row = prefs.get(uid);
      if (!row) return category !== 'marketing';
      if (category === 'booking') return row.email_booking_enabled;
      if (category === 'billing') return row.email_billing_enabled;
      if (category === 'learning') return row.email_learning_enabled;
      return row.email_marketing_enabled;
    },
    enqueue: async (_sql: unknown, input: { dedupeKey?: string | null; templateKey: string }) => {
      inserted.push({ dedupeKey: input.dedupeKey ?? null, templateKey: input.templateKey });
      return { id: randomUUID(), inserted: true };
    },
  };

  const service = new EmailOutboxService(
    {} as never,
    clock,
    new Pagination(config),
    fakeRepo as never,
    config,
  );

  // Disabled booking preference with bypassPrefs=false -> skipped
  const skippedBooking = await service.enqueue({} as never, {
    userId,
    toEmail: 'learner@example.invalid',
    templateKey: 'lesson.booked',
    subject: 'Booked',
    payload: {},
    dedupeKey: 'd1',
    category: 'booking',
    bypassPrefs: false,
  });
  assert.equal(skippedBooking.enqueued, false);
  assert.equal(skippedBooking.skippedByPreference, true);

  // Disabled booking preference with bypassPrefs=true -> enqueued
  const bypassed = await service.enqueue({} as never, {
    userId,
    toEmail: 'learner@example.invalid',
    templateKey: 'auth.password_reset',
    subject: 'Reset',
    payload: {},
    dedupeKey: 'd2',
    category: 'booking',
    bypassPrefs: true,
  });
  assert.equal(bypassed.enqueued, true);
  assert.equal(bypassed.skippedByPreference, false);

  // Default user with no preference row: marketing defaults to false when bypassPrefs=false
  const noRowUser = randomUUID();
  const skippedMarketing = await service.enqueue({} as never, {
    userId: noRowUser,
    toEmail: 'other@example.invalid',
    templateKey: 'promo.offer',
    subject: 'Promo',
    payload: {},
    dedupeKey: 'd3',
    category: 'marketing',
    bypassPrefs: false,
  });
  assert.equal(skippedMarketing.enqueued, false);

  // Enabled billing preference -> enqueued
  const billing = await service.enqueue({} as never, {
    userId,
    toEmail: 'learner@example.invalid',
    templateKey: 'payment.confirmed',
    subject: 'Paid',
    payload: {},
    dedupeKey: 'd4',
    category: 'billing',
    bypassPrefs: false,
  });
  assert.equal(billing.enqueued, true);
  assert.deepEqual(
    inserted.map((item) => item.dedupeKey),
    ['d2', 'd4'],
  );
});

test('EmailOutboxService.processBatch applies exponential backoff and transitions to dead_letter after 5 failures', async () => {
  const clock = new MutableClock();
  const config = makeConfig();
  const row: EmailOutboxRow = {
    id: randomUUID(),
    user_id: randomUUID(),
    to_email: 'student@example.invalid',
    template_key: 'lesson.booked',
    subject: 'Buổi học mới',
    payload_jsonb: { lesson_id: randomUUID() },
    status: 'pending',
    attempts: 0,
    max_attempts: 5,
    next_attempt_at: clock.now(),
    last_error: null,
    dedupe_key: 'lesson:test:booked',
    provider_message_id: null,
    sent_at: null,
    created_at: clock.now(),
    updated_at: clock.now(),
  };

  const fakeDb = {
    transaction: async <T>(work: (tx: unknown) => Promise<T>) => work({}),
  };

  const fakeRepo = {
    claimBatch: async (_tx: unknown, now: Date) => {
      if (
        (row.status === 'pending' || row.status === 'failed') &&
        row.next_attempt_at.getTime() <= now.getTime()
      ) {
        row.status = 'sending';
        row.updated_at = now;
        return [{ ...row }];
      }
      return [];
    },
    markSent: async (_tx: unknown, id: string, providerMessageId: string | null, now: Date) => {
      if (row.id !== id) return;
      row.status = 'sent';
      row.attempts += 1;
      row.provider_message_id = providerMessageId;
      row.sent_at = now;
      row.last_error = null;
      row.updated_at = now;
    },
    markFailed: async (
      _tx: unknown,
      id: string,
      input: {
        attempts: number;
        status: 'failed' | 'dead_letter';
        nextAttemptAt: Date;
        lastError: string;
        now: Date;
      },
    ) => {
      if (row.id !== id) return;
      row.attempts = input.attempts;
      row.status = input.status;
      row.next_attempt_at = input.nextAttemptAt;
      row.last_error = input.lastError;
      row.updated_at = input.now;
    },
  };

  const service = new EmailOutboxService(
    fakeDb as never,
    clock,
    new Pagination(config),
    fakeRepo as never,
    config,
    async () => {
      throw new Error('RESEND_HTTP_500');
    },
  );

  // Attempts 1..4 transition to 'failed' with 1m, 5m, 15m, 1h delays; Attempt 5 -> 'dead_letter'
  const expectedDelays = [60_000, 300_000, 900_000, 3_600_000] as const;
  for (let i = 0; i < expectedDelays.length; i++) {
    const delay = expectedDelays[i] ?? 0;
    const startMs = clock.now().getTime();
    const res = await service.processBatch();
    assert.equal(res.claimed, 1);
    assert.equal(res.failed, 1);
    assert.equal(res.deadLettered, 0);
    assert.equal(row.status, 'failed');
    assert.equal(row.attempts, i + 1);
    assert.equal(row.last_error, 'RESEND_HTTP_500');
    assert.equal(row.next_attempt_at.getTime(), startMs + delay);

    // Too early -> nothing claimed
    clock.instant = new Date(startMs + delay - 1);
    assert.equal((await service.processBatch()).claimed, 0);

    // Advance to due time
    clock.instant = new Date(startMs + delay);
  }

  // 5th attempt -> dead_letter
  const finalRes = await service.processBatch();
  assert.equal(finalRes.claimed, 1);
  assert.equal(finalRes.failed, 0);
  assert.equal(finalRes.deadLettered, 1);
  assert.equal(row.status, 'dead_letter');
  assert.equal(row.attempts, 5);

  // Dead-letter rows are never automatically retried
  clock.instant = new Date(clock.now().getTime() + 24 * 3_600_000);
  assert.equal((await service.processBatch()).claimed, 0);
});
