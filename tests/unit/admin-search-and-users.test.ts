import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { parse } from '../../apps/api/src/bootstrap/input';
import { courseQuery } from '../../apps/api/src/modules/academics/academics.dto';
import { admissionQuery } from '../../apps/api/src/modules/admissions/admissions.schemas';
import { listUsersInput } from '../../apps/api/src/modules/identity/presentation/identity.inputs';
import { UserService } from '../../apps/api/src/modules/identity/application/user.service';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

const makeActor = (id: string, roles: Role[]): Actor => ({
  id,
  roles,
  permissions: roles.includes('admin') ? [...ADMIN_PERMISSIONS] : [],
  display_name: 'Test User',
  email: 'test@example.com',
  must_change_password: false,
  session_id: '00000000-0000-4000-8000-000000000999',
  csrf_token_hash: '0'.repeat(64),
});

const makePagination = () =>
  new Pagination({ env: { CSRF_SECRET: randomUUID() + randomUUID() } } as never);

test('search query q is accepted on users, courses, and admissions inputs', () => {
  assert.equal(parse(listUsersInput, { q: '  Minh Anh  ', role: 'admin' }).q, 'Minh Anh');
  assert.equal(parse(courseQuery, { q: 'IELTS', status: 'active' }).q, 'IELTS');
  assert.equal(
    parse(admissionQuery, { q: 'ngocmai@example.com', kind: 'tutor' }).q,
    'ngocmai@example.com',
  );
  assert.throws(() => parse(listUsersInput, { q: '' }));
  assert.throws(() => parse(courseQuery, { q: 'x'.repeat(121) }));
});

test('UserService.detail enforces admin role and returns 404 when missing', async () => {
  const id = '00000000-0000-4000-8000-000000000010';
  const service = new UserService(
    {} as never,
    {
      find: async (targetId: string) =>
        targetId === id
          ? {
              id,
              email: 'student@example.com',
              display_name: 'Gia Bảo',
              status: 'active' as const,
              must_change_password: false,
              version: 1,
              created_at: new Date('2026-10-01T00:00:00Z'),
              roles: ['student' as const],
            }
          : undefined,
    } as never,
    {} as never,
    {} as never,
    {} as never,
    makePagination(),
  );

  await assert.rejects(
    service.detail(makeActor(id, ['teacher']), id),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
  await assert.rejects(
    service.detail(makeActor(id, ['admin']), '00000000-0000-4000-8000-000000000099'),
    (err: unknown) => err instanceof AppError && err.status === 404,
  );
  const found = await service.detail(makeActor(id, ['admin']), id);
  assert.equal(found.email, 'student@example.com');
  assert.equal(found.created_at, '2026-10-01T00:00:00.000Z');
});

test('UserService.list isolates pagination cursor scope across q changes', async () => {
  const adminId = '00000000-0000-4000-8000-000000000001';
  const row1 = {
    id: '00000000-0000-4000-8000-000000000002',
    email: 'a@example.com',
    display_name: 'An',
    status: 'active' as const,
    must_change_password: false,
    version: 1,
    created_at: '2026-10-02T00:00:00.000Z',
    roles: ['student' as const],
  };
  const row2 = {
    ...row1,
    id: '00000000-0000-4000-8000-000000000003',
    created_at: '2026-10-01T00:00:00.000Z',
  };
  const service = new UserService(
    {} as never,
    { list: async () => [row1, row2] } as never,
    {} as never,
    {} as never,
    {} as never,
    makePagination(),
  );

  const page1 = await service.list(makeActor(adminId, ['admin']), { q: 'An', limit: 1 });
  assert.ok(page1.next_cursor);
  await assert.rejects(
    service.list(makeActor(adminId, ['admin']), {
      q: 'Binh',
      limit: 1,
      cursor: page1.next_cursor,
    }),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_CURSOR',
  );
});
