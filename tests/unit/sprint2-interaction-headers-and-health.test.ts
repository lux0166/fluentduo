import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { HealthController } from '../../apps/api/src/bootstrap/health.controller';
import type { Database } from '../../apps/api/src/shared/database/database';

test('M-P0-03, M-P2-06, M-P3-09: Caddyfile.local allows camera=(self), sets HSTS, proxies /health and /health/*, and avoids conflicting headers on @api', () => {
  const caddy = readFileSync(resolve('infra/caddy/Caddyfile.local'), 'utf8');

  assert.ok(
    !caddy.includes('camera=()'),
    'Caddyfile.local must NOT block camera=() on same-origin classroom pages',
  );
  assert.match(
    caddy,
    /Permissions-Policy\s+"camera=\(self\),\s*geolocation=\(\),\s*microphone=\(self\)"/,
  );
  assert.match(caddy, /Strict-Transport-Security\s+"max-age=31536000;\s*includeSubDomains"/);
  assert.match(caddy, /@api\s+path\s+\/api\/\*\s+\/health\s+\/health\/\*/);
});

test('M-P2-06, M-P3-09: Helmet config aligns X-Frame-Options/Referrer-Policy/CSP with Caddy and /health root endpoint returns ok', () => {
  const createAppSource = readFileSync(resolve('apps/api/src/bootstrap/create-app.ts'), 'utf8');
  assert.match(
    createAppSource,
    /exclude:\s*\[\s*'health',\s*'health\/live',\s*'health\/ready'\s*\]/,
  );
  assert.match(createAppSource, /frameguard:\s*\{\s*action:\s*'deny'\s*\}/);
  assert.match(createAppSource, /policy:\s*'strict-origin-when-cross-origin'/);
  assert.match(createAppSource, /frameAncestors:\s*\[\s*"'none'"\s*\]/);

  const controller = new HealthController({} as Database);
  assert.equal(typeof (controller as unknown as { root?: () => unknown }).root, 'function');
  assert.deepEqual((controller as unknown as { root: () => unknown }).root(), { status: 'ok' });
});
