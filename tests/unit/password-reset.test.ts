import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { MemoryThrottleStore } from '../../apps/api/src/shared/authorization/throttle-store';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import {
  PASSWORD_RESET_TOKEN_TTL_MS,
  PasswordResetService,
  type PasswordResetEmailDispatcher,
  type PasswordResetEmailPayload,
} from '../../apps/api/src/modules/identity/application/password-reset.service';
import {
  normalizeIpAddress,
  parseDeviceLabel,
} from '../../apps/api/src/modules/identity/domain/device-label';
import { hashToken } from '../../apps/api/src/modules/identity/domain/session-tokens';
import type { PasswordResetRepository } from '../../apps/api/src/modules/identity/infrastructure/password-reset.repository';
import type { SessionRepository } from '../../apps/api/src/modules/identity/infrastructure/session.repository';
import type {
  CredentialUser,
  UserRepository,
} from '../../apps/api/src/modules/identity/infrastructure/user.repository';

class MutableClock extends Clock {
  time = Date.parse('2026-12-01T10:00:00.000Z');
  override now(): Date {
    return new Date(this.time);
  }
}

interface StoredToken {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date;
  used_at: Date | null;
  requested_ip: string | null;
  created_at: Date;
}

function makeHarness() {
  const clock = new MutableClock();
  const config = new AppConfig({
    APP_ORIGIN: 'https://test.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'unit-fixture-secret-with-at-least-32-chars',
  });
  const passwords = new PasswordHasher();
  const usersByEmail = new Map<string, CredentialUser>();
  const usersById = new Map<string, CredentialUser>();
  const tokens: StoredToken[] = [];
  const sentEmails: PasswordResetEmailPayload[] = [];
  const revokedUsers: Array<{ userId: string; at: Date; exceptSession: string | null }> = [];
  const auditActions: Array<{ action: string; entityType: string; entityId: string | null }> = [];

  const fakeTx = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('INSERT INTO audit_events')) {
        auditActions.push({
          action: String(params[2]),
          entityType: String(params[3]),
          entityId: (params[4] as string | null) ?? null,
        });
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as SqlClient;

  const fakeDb = {
    query: fakeTx.query,
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>) => fn(fakeTx),
  } as unknown as Database;

  const fakeUsers = {
    credentials: async (email: string) => usersByEmail.get(email.trim().toLowerCase()),
    lock: async (_tx: SqlClient, id: string) => usersById.get(id),
    password: async (_tx: SqlClient, userId: string, hash: string, mustChange: boolean) => {
      const user = usersById.get(userId);
      if (user) {
        user.password_hash = hash;
        user.must_change_password = mustChange;
        user.version += 1;
      }
    },
  } as unknown as UserRepository;

  const fakeSessions = {
    revokeForUser: async (
      _tx: SqlClient,
      userId: string,
      now: Date,
      exceptSession: string | null = null,
    ) => {
      revokedUsers.push({ userId, at: now, exceptSession });
    },
  } as unknown as SessionRepository;

  const fakeResets = {
    create: async (
      _tx: SqlClient,
      input: {
        id: string;
        userId: string;
        tokenHash: string;
        expiresAt: Date;
        requestedIp: string | null;
        createdAt: Date;
      },
    ) => {
      tokens.push({
        id: input.id,
        user_id: input.userId,
        token_hash: input.tokenHash,
        expires_at: input.expiresAt,
        used_at: null,
        requested_ip: input.requestedIp,
        created_at: input.createdAt,
      });
    },
    invalidateActiveForUser: async (_tx: SqlClient, userId: string, usedAt: Date) => {
      for (const row of tokens) {
        if (row.user_id === userId && row.used_at === null) row.used_at = usedAt;
      }
    },
    findByTokenHash: async (_sql: SqlClient, tokenHash: string) =>
      tokens.find((row) => row.token_hash === tokenHash),
    lockByTokenHash: async (_tx: SqlClient, tokenHash: string) =>
      tokens.find((row) => row.token_hash === tokenHash),
  } as unknown as PasswordResetRepository;

  const dispatcher: PasswordResetEmailDispatcher = {
    dispatch: async (_tx, payload) => {
      sentEmails.push(payload);
    },
  };

  const service = new PasswordResetService(
    fakeDb,
    fakeUsers,
    fakeSessions,
    fakeResets,
    passwords,
    clock,
    config,
    dispatcher,
    new MemoryThrottleStore(),
  );

  async function seedUser(status: 'active' | 'blocked' = 'active', mustChangePassword = false) {
    const id = randomUUID();
    const email = `user-${id.slice(0, 8)}@example.invalid`;
    const user: CredentialUser = {
      id,
      email,
      display_name: 'Unit User',
      status,
      must_change_password: mustChangePassword,
      version: 1,
      created_at: new Date(clock.time).toISOString(),
      roles: ['student'],
      permissions: [],
      admin_roles: [],
      password_hash: await passwords.hash('old-unit-password-012345'),
    };
    usersByEmail.set(email, user);
    usersById.set(id, user);
    return user;
  }

  return {
    clock,
    passwords,
    tokens,
    sentEmails,
    revokedUsers,
    auditActions,
    service,
    seedUser,
  };
}

test('parseDeviceLabel extracts normalized browser and OS labels safely', () => {
  assert.equal(
    parseDeviceLabel(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ),
    'Chrome · Windows',
  );
  assert.equal(
    parseDeviceLabel(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    ),
    'Edge · Windows',
  );
  assert.equal(
    parseDeviceLabel(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    ),
    'Safari · iOS',
  );
  assert.equal(
    parseDeviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) Gecko/20100101 Firefox/133.0'),
    'Firefox · macOS',
  );
  assert.equal(
    parseDeviceLabel(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    ),
    'Chrome · Android',
  );
  assert.equal(parseDeviceLabel(undefined), 'Thiết bị không xác định');
  assert.equal(parseDeviceLabel('   '), 'Thiết bị không xác định');
});

test('normalizeIpAddress strips IPv4-mapped IPv6 prefix and rejects non-IP strings', () => {
  assert.equal(normalizeIpAddress('203.0.113.10'), '203.0.113.10');
  assert.equal(normalizeIpAddress('::ffff:127.0.0.1'), '127.0.0.1');
  assert.equal(normalizeIpAddress('2001:db8::1'), '2001:db8::1');
  assert.equal(normalizeIpAddress('unknown'), null);
  assert.equal(normalizeIpAddress(undefined), null);
});

test('requestReset issues a 15-minute SHA-256 token with #token= fragment and invalidates prior tokens', async () => {
  const { clock, tokens, sentEmails, service, seedUser } = makeHarness();
  const user = await seedUser('active');

  const firstResult = await service.requestReset(user.email, '203.0.113.10');
  assert.deepEqual(firstResult, { accepted: true });
  assert.equal(tokens.length, 1);
  assert.equal(sentEmails.length, 1);
  const firstEmail = sentEmails[0];
  const firstTokenRow = tokens[0];
  assert.ok(firstEmail);
  assert.ok(firstTokenRow);

  const firstUrl = new URL(firstEmail.resetUrl);
  assert.equal(firstUrl.pathname, '/dat-lai-mat-khau');
  assert.ok(firstUrl.hash.startsWith('#token='));
  const firstRawToken = new URLSearchParams(firstUrl.hash.slice(1)).get('token');
  assert.ok(firstRawToken);
  assert.match(firstRawToken, /^[a-f0-9]{64}$/);
  assert.equal(firstTokenRow.token_hash, hashToken(firstRawToken));
  assert.equal(firstTokenRow.expires_at.getTime() - clock.time, 15 * 60 * 1000);
  assert.equal(PASSWORD_RESET_TOKEN_TTL_MS, 15 * 60 * 1000);

  clock.time += 60_000;
  await service.requestReset(user.email, '203.0.113.10');
  assert.equal(tokens.length, 2);
  const secondTokenRow = tokens[1];
  assert.ok(secondTokenRow);
  assert.ok(firstTokenRow.used_at instanceof Date);
  assert.equal(secondTokenRow.used_at, null);

  await assert.rejects(
    () => service.confirmReset(firstRawToken, 'new-unit-password-012345', '203.0.113.10'),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 422 &&
      err.code === 'RESET_TOKEN_INVALID_OR_EXPIRED',
  );
});

test('requestReset returns accepted:true silently without issuing tokens for unknown or blocked users', async () => {
  const { tokens, sentEmails, service, seedUser } = makeHarness();
  const blockedUser = await seedUser('blocked');

  assert.deepEqual(await service.requestReset('missing@example.invalid', '203.0.113.11'), {
    accepted: true,
  });
  assert.deepEqual(await service.requestReset(blockedUser.email, '203.0.113.11'), {
    accepted: true,
  });
  assert.equal(tokens.length, 0);
  assert.equal(sentEmails.length, 0);
});

test('confirmReset enforces 15m TTL, single-use 422, clears must_change_password, revokes sessions and audits', async () => {
  const { clock, passwords, tokens, sentEmails, revokedUsers, auditActions, service, seedUser } =
    makeHarness();
  const user = await seedUser('active', true);

  await service.requestReset(user.email, '203.0.113.20');
  const firstEmail = sentEmails[0];
  assert.ok(firstEmail);
  const rawToken = new URLSearchParams(new URL(firstEmail.resetUrl).hash.slice(1)).get('token');
  assert.ok(rawToken);

  // Expired at exact 15m boundary
  clock.time += 15 * 60 * 1000;
  await assert.rejects(
    () => service.confirmReset(rawToken, 'new-unit-password-012345', '203.0.113.20'),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 422 &&
      err.code === 'RESET_TOKEN_INVALID_OR_EXPIRED',
  );

  // Fresh token succeeds before expiry and cannot be reused
  await service.requestReset(user.email, '203.0.113.20');
  const secondEmail = sentEmails[1];
  assert.ok(secondEmail);
  const freshToken = new URLSearchParams(new URL(secondEmail.resetUrl).hash.slice(1)).get('token');
  assert.ok(freshToken);
  clock.time += 5 * 60 * 1000;
  await service.confirmReset(freshToken, 'brand-new-unit-password-012345', '203.0.113.20');

  assert.equal(user.must_change_password, false);
  assert.equal(await passwords.verify(user.password_hash, 'brand-new-unit-password-012345'), true);
  assert.equal(
    tokens.every((t) => t.used_at !== null),
    true,
  );
  assert.equal(revokedUsers.length, 1);
  const revocation = revokedUsers[0];
  assert.ok(revocation);
  assert.equal(revocation.userId, user.id);
  assert.equal(revocation.exceptSession, null);
  assert.deepEqual(auditActions, [
    { action: 'auth.password_reset_self', entityType: 'user', entityId: user.id },
  ]);

  await assert.rejects(
    () => service.confirmReset(freshToken, 'another-unit-password-012345', '203.0.113.20'),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 422 &&
      err.code === 'RESET_TOKEN_INVALID_OR_EXPIRED',
  );
});
