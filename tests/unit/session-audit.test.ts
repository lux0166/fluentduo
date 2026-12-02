import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { MemoryThrottleStore } from '../../apps/api/src/shared/authorization/throttle-store';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { SessionService } from '../../apps/api/src/modules/identity/application/session.service';
import type { SessionRepository } from '../../apps/api/src/modules/identity/infrastructure/session.repository';
import type {
  CredentialUser,
  UserRepository,
} from '../../apps/api/src/modules/identity/infrastructure/user.repository';

class FixedClock extends Clock {
  time = Date.parse('2026-12-02T10:00:00.000Z');
  override now(): Date {
    return new Date(this.time);
  }
}

interface RecordedAuditEvent {
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  safe_metadata: Record<string, unknown>;
}

function makeHarness(options: { mfaEnabledAt?: Date | null } = {}) {
  const clock = new FixedClock();
  const config = new AppConfig({
    APP_ORIGIN: 'https://test.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'unit-fixture-secret-with-at-least-32-chars',
  });
  const passwords = new PasswordHasher();
  const usersByEmail = new Map<string, CredentialUser>();
  const usersById = new Map<string, CredentialUser>();
  const auditEvents: RecordedAuditEvent[] = [];
  const createdSessions: Array<{ id: string; userId: string }> = [];
  const revokedSessions: Array<{ sql: SqlClient; sessionId: string; now: Date }> = [];
  let transactionCount = 0;

  const fakeTx = {
    query: async (sql: string, params: readonly unknown[] = []) => {
      if (sql.includes('INSERT INTO audit_events')) {
        auditEvents.push({
          actor_id: (params[1] as string | null) ?? null,
          action: String(params[2]),
          entity_type: String(params[3]),
          entity_id: (params[4] as string | null) ?? null,
          safe_metadata: JSON.parse(String(params[6] ?? '{}')) as Record<string, unknown>,
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM user_mfa_totp')) {
        return options.mfaEnabledAt
          ? { rows: [{ enabled_at: options.mfaEnabledAt }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as SqlClient;

  const fakeDb = {
    query: async () => ({ rows: [], rowCount: 0 }),
    transaction: async <T>(work: (tx: SqlClient) => Promise<T>) => {
      transactionCount += 1;
      return work(fakeTx);
    },
  } as unknown as Database;

  const fakeUsers = {
    credentials: async (email: string) => usersByEmail.get(email.trim().toLowerCase()),
    lock: async (tx: SqlClient, id: string) => {
      assert.equal(tx, fakeTx);
      return usersById.get(id);
    },
  } as unknown as UserRepository;

  const fakeSessions = {
    purgeExpired: async (tx: SqlClient) => {
      assert.equal(tx, fakeTx);
    },
    revokeByTokenHash: async (tx: SqlClient) => {
      assert.equal(tx, fakeTx);
    },
    create: async (tx: SqlClient, id: string, userId: string) => {
      assert.equal(tx, fakeTx);
      createdSessions.push({ id, userId });
    },
    revoke: async (sql: SqlClient, sessionId: string, now: Date) => {
      revokedSessions.push({ sql, sessionId, now });
    },
  } as unknown as SessionRepository;

  const service = new SessionService(
    fakeDb,
    fakeUsers,
    fakeSessions,
    passwords,
    clock,
    config,
    new MemoryThrottleStore(),
  );

  async function seedUser(
    id: string,
    email: string,
    password: string,
    status: 'active' | 'blocked' = 'active',
  ): Promise<CredentialUser> {
    const hash = await passwords.hash(password);
    const user: CredentialUser = {
      id,
      email,
      display_name: 'Audit Test User',
      status,
      must_change_password: false,
      version: 1,
      created_at: clock.now(),
      roles: ['teacher'],
      permissions: [],
      admin_roles: [],
      password_hash: hash,
    };
    usersByEmail.set(email.trim().toLowerCase(), user);
    usersById.set(id, user);
    return user;
  }

  return {
    service,
    clock,
    fakeTx,
    auditEvents,
    createdSessions,
    revokedSessions,
    getTransactionCount: () => transactionCount,
    seedUser,
  };
}

test('SessionService.login writes auth.session_created audit event inside the transaction', async () => {
  const harness = makeHarness();
  const user = await harness.seedUser(
    '00000000-0000-4000-8000-000000000101',
    'teacher.audit@fluentduo.tech',
    'ValidPassword!2026',
  );

  const result = await harness.service.login(
    user.email,
    'ValidPassword!2026',
    '203.0.113.10',
    undefined,
    'Mozilla/5.0',
  );

  assert.equal(result.user.id, user.id);
  assert.equal(harness.getTransactionCount(), 1);
  assert.equal(harness.createdSessions.length, 1);
  const sessionId = harness.createdSessions[0]?.id;
  assert.ok(sessionId);

  assert.equal(harness.auditEvents.length, 1);
  assert.deepEqual(harness.auditEvents[0], {
    actor_id: user.id,
    action: 'auth.session_created',
    entity_type: 'session',
    entity_id: sessionId,
    safe_metadata: { mfa_required: false },
  });
});

test('SessionService.login on wrong password or inactive user throws INVALID_CREDENTIALS and writes zero audit rows', async () => {
  const harness = makeHarness();
  const activeUser = await harness.seedUser(
    '00000000-0000-4000-8000-000000000102',
    'active.audit@fluentduo.tech',
    'ValidPassword!2026',
    'active',
  );
  const blockedUser = await harness.seedUser(
    '00000000-0000-4000-8000-000000000103',
    'blocked.audit@fluentduo.tech',
    'ValidPassword!2026',
    'blocked',
  );

  await assert.rejects(
    () => harness.service.login(activeUser.email, 'WrongPassword!2026', '203.0.113.11'),
    (error: unknown) =>
      error instanceof AppError && error.status === 401 && error.code === 'INVALID_CREDENTIALS',
  );

  await assert.rejects(
    () => harness.service.login(blockedUser.email, 'ValidPassword!2026', '203.0.113.12'),
    (error: unknown) =>
      error instanceof AppError && error.status === 401 && error.code === 'INVALID_CREDENTIALS',
  );

  assert.equal(harness.createdSessions.length, 0);
  assert.equal(harness.auditEvents.length, 0);
});

test('SessionService.issueSessionForVerifiedUser writes auth.session_created audit event inside the transaction', async () => {
  const harness = makeHarness({ mfaEnabledAt: new Date('2026-12-01T00:00:00.000Z') });
  const user = await harness.seedUser(
    '00000000-0000-4000-8000-000000000104',
    'verified.audit@fluentduo.tech',
    'ValidPassword!2026',
  );

  const result = await harness.service.issueSessionForVerifiedUser(
    user.id,
    '203.0.113.13',
    undefined,
    'Mozilla/5.0',
  );

  assert.equal(result.user.id, user.id);
  assert.equal(result.mfa_required, true);
  assert.equal(harness.getTransactionCount(), 1);
  assert.equal(harness.createdSessions.length, 1);
  const sessionId = harness.createdSessions[0]?.id;
  assert.ok(sessionId);

  assert.equal(harness.auditEvents.length, 1);
  assert.deepEqual(harness.auditEvents[0], {
    actor_id: user.id,
    action: 'auth.session_created',
    entity_type: 'session',
    entity_id: sessionId,
    safe_metadata: { mfa_required: true },
  });
});

test('SessionService.logout revokes session and writes auth.session_revoked audit event inside a DB transaction', async () => {
  const harness = makeHarness();
  const actor: Actor = {
    id: '00000000-0000-4000-8000-000000000105',
    roles: ['admin'],
    permissions: [],
    display_name: 'Admin Audit',
    email: 'admin.audit@fluentduo.tech',
    must_change_password: false,
    session_id: '00000000-0000-4000-8000-000000000205',
    csrf_token_hash: '0'.repeat(64),
    csrf_nonce: null,
  };

  await harness.service.logout(actor);

  assert.equal(harness.getTransactionCount(), 1);
  assert.equal(harness.revokedSessions.length, 1);
  assert.equal(harness.revokedSessions[0]?.sql, harness.fakeTx);
  assert.equal(harness.revokedSessions[0]?.sessionId, actor.session_id);
  assert.equal(harness.revokedSessions[0]?.now.getTime(), harness.clock.now().getTime());

  assert.equal(harness.auditEvents.length, 1);
  assert.deepEqual(harness.auditEvents[0], {
    actor_id: actor.id,
    action: 'auth.session_revoked',
    entity_type: 'session',
    entity_id: actor.session_id,
    safe_metadata: {},
  });
});
