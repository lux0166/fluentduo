import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveNotificationCategory } from '../../apps/api/src/modules/notifications/infrastructure/notifications.repository';

test('deriveNotificationCategory classifies rescheduled lessons as alert before lesson_reminder fallback', () => {
  assert.equal(
    deriveNotificationCategory(
      'lesson:00000000-0000-4000-8000-000000000001:rescheduled:00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000001',
    ),
    'alert',
  );
  assert.equal(
    deriveNotificationCategory(
      'lesson:00000000-0000-4000-8000-000000000001:spaced_24h:00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000001',
    ),
    'spaced_review',
  );
  assert.equal(
    deriveNotificationCategory(
      'lesson:00000000-0000-4000-8000-000000000001:reminder:00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000001',
    ),
    'lesson_reminder',
  );
  assert.equal(
    deriveNotificationCategory(
      'payment:00000000-0000-4000-8000-000000000003:confirmed:00000000-0000-4000-8000-000000000002',
      null,
    ),
    'general',
  );
});
