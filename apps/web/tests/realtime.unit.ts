import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { nextReconnectDelayMs, parseRealtimePayload, useRealtimeStream } from '../src/realtime';
import { NotificationPreferencesCard } from '../src/notification-preferences-card';

test('nextReconnectDelayMs backs off exponentially and caps at 30 seconds', () => {
  assert.equal(nextReconnectDelayMs(0), 1_000);
  assert.equal(nextReconnectDelayMs(1), 2_000);
  assert.equal(nextReconnectDelayMs(2), 4_000);
  assert.equal(nextReconnectDelayMs(3), 8_000);
  assert.equal(nextReconnectDelayMs(4), 16_000);
  assert.equal(nextReconnectDelayMs(5), 30_000);
  assert.equal(nextReconnectDelayMs(10), 30_000);
});

test('parseRealtimePayload tolerates empty and malformed payloads safely', () => {
  assert.deepEqual(parseRealtimePayload('{"order_id":"123"}'), { order_id: '123' });
  assert.deepEqual(parseRealtimePayload(''), {});
  assert.deepEqual(parseRealtimePayload('not-json'), {});
  assert.deepEqual(parseRealtimePayload('null'), {});
});

test('useRealtimeStream and NotificationPreferencesCard render safely without EventSource/window in SSR', () => {
  function Probe() {
    const { connected } = useRealtimeStream({
      'chat.message': () => undefined,
    });
    return createElement('span', null, connected ? 'online' : 'offline');
  }

  const probeHtml = renderToStaticMarkup(createElement(Probe));
  assert.equal(probeHtml, '<span>offline</span>');

  const prefsHtml = renderToStaticMarkup(
    createElement(NotificationPreferencesCard, {
      userId: '11111111-1111-4111-8111-111111111111',
    }),
  );
  assert.match(prefsHtml, /Thông báo đẩy/);
});
