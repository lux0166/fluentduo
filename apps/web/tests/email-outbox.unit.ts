import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  AdminEmailOutboxPage,
  canRetryOutboxItem,
  OUTBOX_STATUS_LABELS,
} from '../src/admin/admin-email-outbox';
import { NotificationPreferencesCard } from '../src/notification-preferences-card';

test('AdminEmailOutbox helpers identify retryable statuses and render Vietnamese labels', () => {
  assert.equal(canRetryOutboxItem('failed'), true);
  assert.equal(canRetryOutboxItem('dead_letter'), true);
  assert.equal(canRetryOutboxItem('pending'), false);
  assert.equal(canRetryOutboxItem('sending'), false);
  assert.equal(canRetryOutboxItem('sent'), false);
  assert.equal(OUTBOX_STATUS_LABELS.dead_letter, 'Dead-letter');
});

test('NotificationPreferencesCard and AdminEmailOutboxPage render cleanly in SSR', () => {
  const prefsHtml = renderToStaticMarkup(
    createElement(NotificationPreferencesCard, {
      userId: '11111111-1111-4111-8111-111111111111',
    }),
  );
  assert.match(prefsHtml, /Cài đặt thông báo email/);

  const outboxHtml = renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(AdminEmailOutboxPage)),
  );
  assert.match(outboxHtml, /Hàng đợi Email \(Outbox\)/);
});
