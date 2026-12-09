/* FluentDuo Web Push Service Worker */

function sanitizeActionUrl(raw) {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/';
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin !== self.location.origin) {
      return '/';
    }
    if (!parsed.pathname.startsWith('/')) {
      return '/';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/';
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let payload = {};
      if (event.data) {
        try {
          payload = event.data.json() ?? {};
        } catch {
          try {
            const text = event.data.text();
            payload = text ? { body: text } : {};
          } catch {
            payload = {};
          }
        }
      }

      const title =
        typeof payload.title === 'string' && payload.title.trim()
          ? payload.title.trim()
          : 'FluentDuo';
      const body = typeof payload.body === 'string' ? payload.body : '';
      const rawUrl =
        (payload.data && typeof payload.data === 'object' ? payload.data.action_url : undefined) ??
        payload.action_url ??
        payload.url ??
        '/';
      const actionUrl = sanitizeActionUrl(rawUrl);
      const tag = typeof payload.tag === 'string' && payload.tag ? payload.tag : undefined;

      await self.registration.showNotification(title, {
        body,
        ...(tag ? { tag } : {}),
        data: { action_url: actionUrl },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification?.data?.action_url ?? event.notification?.data?.url ?? '/';
  const actionUrl = sanitizeActionUrl(rawUrl);
  const targetUrl = new URL(actionUrl, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        try {
          if (new URL(client.url).origin === self.location.origin) {
            if (typeof client.focus === 'function') {
              await client.focus();
            }
            if (typeof client.navigate === 'function') {
              await client.navigate(targetUrl);
            }
            return;
          }
        } catch {
          // Ignore invalid client URLs and continue scanning open tabs.
        }
      }
      if (typeof self.clients.openWindow === 'function') {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
