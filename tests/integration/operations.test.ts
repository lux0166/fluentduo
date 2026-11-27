import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { NotificationsService } from '../../apps/api/src/modules/notifications/notifications.service';
import { NotificationsRepository } from '../../apps/api/src/modules/notifications/infrastructure/notifications.repository';
import { AuditService } from '../../apps/api/src/modules/audit/audit.service';
import { AuditRepository } from '../../apps/api/src/modules/audit/infrastructure/audit.repository';

class OperationsClock extends Clock {
  override now() {
    return new Date('2026-10-24T10:00:00Z');
  }
}
const clock = new OperationsClock();
let db: Database;
let fixtures: Pool;
let notifications: NotificationsService;
let audit: AuditService;
let student: Actor;
let teacher: Actor;
let outsider: Actor;
let admin: Actor;
let enrollmentId: string;
const fail = (code: string) => (error: unknown) => error instanceof AppError && error.code === code;
async function actor(role: Role): Promise<Actor> {
  const id = randomUUID();
  const email = `operations-${id}@example.invalid`;
  await fixtures.query(
    'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,false)',
    [id, email, 'fixture-not-a-login-hash', `Operations fixture ${role}`],
  );
  await fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
  if (role === 'teacher')
    await fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [id]);
  if (role === 'student')
    await fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [id]);
  return {
    id,
    email,
    roles: [role],
    permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
    display_name: `Operations fixture ${role}`,
    must_change_password: false,
    session_id: randomUUID(),
    csrf_token_hash: 'fixture-not-used-by-service',
  };
}
async function reminder(
  lessonId: string | null,
  userId = student.id,
  dueAt = '2026-10-24T09:00:00Z',
) {
  const id = randomUUID();
  await fixtures.query(
    'INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [id, userId, lessonId, `integration:${id}`, 'Nhắc lịch kiểm thử', 'Nội dung kiểm thử', dueAt],
  );
  return id;
}
async function lesson(startsAt: string, status: 'scheduled' | 'cancelled') {
  const id = randomUUID();
  const availability = randomUUID();
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  await fixtures.query(
    'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
    [availability, teacher.id, start, end],
  );
  await fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,cancellation_policy,cancellation_reason,cancelled_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      enrollmentId,
      availability,
      start,
      status,
      status === 'cancelled' ? 'refundable' : null,
      status === 'cancelled' ? 'Integration fixture' : null,
      status === 'cancelled' ? clock.now() : null,
    ],
  );
  return id;
}
before(async () => {
  const runtime = process.env.TEST_DATABASE_URL;
  const migrator = process.env.TEST_MIGRATOR_DATABASE_URL;
  if (!runtime || !migrator) throw new Error('Test database URLs are required');
  const config = new AppConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: runtime,
    APP_ORIGIN: 'https://operations.example.invalid',
    CSRF_SECRET: randomUUID() + randomUUID(),
  });
  db = new Database(config);
  fixtures = new Pool({ connectionString: migrator, max: 2 });
  const pagination = new Pagination(config);
  notifications = new NotificationsService(db, clock, pagination, new NotificationsRepository());
  audit = new AuditService(db, clock, pagination, new AuditRepository());
  student = await actor('student');
  teacher = await actor('teacher');
  outsider = await actor('student');
  admin = await actor('admin');
  const courseId = randomUUID();
  enrollmentId = randomUUID();
  await fixtures.query(
    'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,12,1200000)',
    [courseId, `O-${courseId}`, 'Operations fixture'],
  );
  await fixtures.query(
    'INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,$5,12,1200000)',
    [enrollmentId, student.id, teacher.id, courseId, 'Operations fixture'],
  );
});
after(async () => {
  if (notifications) notifications.onModuleDestroy();
  if (db) await db.onApplicationShutdown();
  if (fixtures) await fixtures.end();
});

test('concurrent reminder workers deduplicate delivery and cancel stale lesson reminders', async () => {
  const scheduled = await lesson('2026-10-24T12:00:00Z', 'scheduled');
  const cancelled = await lesson('2026-10-24T14:00:00Z', 'cancelled');
  const expired = await lesson('2026-10-24T07:00:00Z', 'scheduled');
  const deliveredId = await reminder(scheduled);
  const cancelledId = await reminder(cancelled);
  const expiredId = await reminder(expired);
  const futureId = await reminder(scheduled, student.id, '2026-10-24T11:00:00Z');
  const genericId = await reminder(null);
  const foreignId = await reminder(null, outsider.id);
  await Promise.all([notifications.deliverDue(), notifications.deliverDue()]);
  const rows = await fixtures.query<{ id: string; status: string; delivered_at: Date | null }>(
    'SELECT id,status,delivered_at FROM notifications WHERE id=ANY($1::uuid[])',
    [[deliveredId, cancelledId, expiredId, futureId, genericId, foreignId]],
  );
  const byId = new Map(rows.rows.map((row) => [row.id, row]));
  assert.equal(byId.get(deliveredId)?.status, 'delivered');
  assert.equal(byId.get(genericId)?.status, 'delivered');
  assert.equal(byId.get(cancelledId)?.status, 'cancelled');
  assert.equal(byId.get(expiredId)?.status, 'cancelled');
  assert.equal(byId.get(futureId)?.status, 'pending');
  const first = await notifications.list(student, { limit: 1 }, true);
  assert.equal(first.items.length, 1);
  assert.equal(first.unread_count, 2);
  assert.ok(first.next_cursor);
  const second = await notifications.list(student, { limit: 1, cursor: first.next_cursor }, true);
  assert.equal(second.unread_count, 2);
  assert.equal((await notifications.list(outsider, { limit: 1 }, true)).unread_count, 1);
  const page = await notifications.list(student, { limit: 100 });
  assert.equal('unread_count' in page, false);
  assert.ok(page.items.some((item) => item.id === deliveredId));
  for (const id of [cancelledId, expiredId, futureId, foreignId])
    assert.ok(!page.items.some((item) => item.id === id));
  await assert.rejects(notifications.read(outsider, deliveredId), fail('NOT_FOUND'));
  await assert.rejects(notifications.read(student, futureId), fail('NOT_FOUND'));
  await notifications.read(student, deliveredId);
  await notifications.read(student, deliveredId);
  const read = await fixtures.query<{ status: string; read_at: Date }>(
    'SELECT status,read_at FROM notifications WHERE id=$1',
    [deliveredId],
  );
  assert.equal(read.rows[0]?.status, 'read');
  assert.equal((await notifications.list(student, { limit: 1 }, true)).unread_count, 1);
  assert.equal(read.rows[0]?.read_at.toISOString(), clock.now().toISOString());
  await notifications.deliverDue();
  const stable = await fixtures.query<{ delivered_at: Date }>(
    'SELECT delivered_at FROM notifications WHERE id=$1',
    [genericId],
  );
  assert.equal(
    stable.rows[0]?.delivered_at.toISOString(),
    byId.get(genericId)?.delivered_at?.toISOString(),
  );
});

test('audit reads require admin, enforce a 90-day window, and redact non-whitelisted metadata', async () => {
  const entityId = randomUUID();
  const ids: string[] = [];
  for (const fraction of ['000001', '000002', '000003']) {
    const id = randomUUID();
    ids.push(id);
    await fixtures.query(
      'INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,trace_id,safe_metadata,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        id,
        admin.id,
        'integration.audit',
        'integration',
        entityId,
        randomUUID(),
        JSON.stringify({
          status: 'active',
          reason: 'Fixture evidence',
          password: 'must-not-leak',
          cookie: 'must-not-leak',
          contact: { private: 'must-not-leak' },
        }),
        `2026-10-24T09:00:00.${fraction}Z`,
      ],
    );
  }
  const filter = { entity_type: 'integration', entity_id: entityId, limit: 1 };
  await assert.rejects(audit.list(student, filter), fail('FORBIDDEN'));
  await assert.rejects(
    audit.list(admin, { ...filter, from: '2026-01-01T00:00:00Z', to: '2026-10-24T00:00:00Z' }),
    fail('INVALID_AUDIT_WINDOW'),
  );
  const seen: string[] = [];
  let cursor: string | undefined;
  for (let count = 0; count < 5; count++) {
    const page = await audit.list(admin, { ...filter, cursor });
    seen.push(...page.items.map((row) => row.id));
    for (const row of page.items)
      assert.deepEqual(row.safe_metadata, { status: 'active', reason: 'Fixture evidence' });
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  assert.deepEqual(seen, [...ids].reverse());
  const first = await audit.list(admin, filter);
  assert.ok(first.next_cursor);
  await assert.rejects(
    audit.list(admin, { ...filter, entity_id: randomUUID(), cursor: first.next_cursor }),
    fail('INVALID_CURSOR'),
  );
});
