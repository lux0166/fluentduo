import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { parse } from '../../apps/api/src/bootstrap/input';
import { userOutput } from '../../apps/api/src/bootstrap/output-schemas';
import { RbacService } from '../../apps/api/src/modules/identity/application/rbac.service';
import { UserService } from '../../apps/api/src/modules/identity/application/user.service';
import type { AdminRoleRow } from '../../apps/api/src/modules/identity/infrastructure/rbac.repository';
import { SessionRepository } from '../../apps/api/src/modules/identity/infrastructure/session.repository';
import type { SafeUser } from '../../apps/api/src/modules/identity/infrastructure/user.repository';
import {
  createUserInput,
  patchUserInput,
  updateUserRolesInput,
} from '../../apps/api/src/modules/identity/presentation/identity.inputs';
import {
  createAdminRoleInput,
  deleteAdminRoleQuery,
  updateAdminRoleInput,
} from '../../apps/api/src/modules/identity/presentation/rbac.inputs';
import {
  hasAnyPermission,
  hasPermission,
  isAdminWithAnyPermission,
  isAdminWithPermission,
  isPermissionSubset,
  requireAnyPermission,
  requirePermission,
  type Actor,
  type Role,
} from '../../apps/api/src/shared/authorization/actor';
import {
  ADMIN_PERMISSION_CATALOG,
  ADMIN_PERMISSIONS,
  SUPER_ADMIN_ROLE_ID,
  SYSTEM_ROLE_IDS,
  type AdminPermission,
} from '../../apps/api/src/shared/authorization/permissions';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { expectedPublicTables } from '../helpers/schema';

class FixedClock extends Clock {
  override now(): Date {
    return new Date('2026-11-26T12:00:00.000Z');
  }
}

const makePagination = () =>
  new Pagination({ env: { CSRF_SECRET: randomUUID() + randomUUID() } } as never);

const makeActor = (
  id: string,
  roles: Role[],
  permissions: readonly AdminPermission[] = [],
): Actor => ({
  id,
  roles,
  permissions,
  display_name: 'RBAC Test Actor',
  email: 'rbac@example.invalid',
  must_change_password: false,
  session_id: '00000000-0000-4000-8000-000000000901',
  csrf_token_hash: '0'.repeat(64),
});

const appError =
  (status: number, code: string) =>
  (error: unknown): boolean =>
    error instanceof AppError && error.status === status && error.code === code;

test('ADMIN_PERMISSIONS and ADMIN_PERMISSION_CATALOG define all 18 permissions and 3 sensitive flags', () => {
  assert.equal(ADMIN_PERMISSIONS.length, 18);
  assert.equal(new Set(ADMIN_PERMISSIONS).size, 18);
  assert.equal(ADMIN_PERMISSION_CATALOG.length, 18);
  assert.deepEqual(
    ADMIN_PERMISSION_CATALOG.map((item) => item.code),
    [...ADMIN_PERMISSIONS],
  );
  const sensitive = ADMIN_PERMISSION_CATALOG.filter((item) => item.sensitive).map(
    (item) => item.code,
  );
  assert.deepEqual(sensitive.sort(), [
    'ai.settings.manage',
    'billing.refunds.approve',
    'rbac.manage',
  ]);
  assert.equal(Object.keys(SYSTEM_ROLE_IDS).length, 5);
  assert.equal(SYSTEM_ROLE_IDS.super_admin, SUPER_ADMIN_ROLE_ID);
});

test('migration 0032_admin_rbac.sql and expectedPublicTables include RBAC schema, triggers, backfill and grants', () => {
  const sql = readFileSync(resolve('database/migrations/0032_admin_rbac.sql'), 'utf8');
  assert.match(sql, /CREATE TABLE admin_roles/);
  assert.match(sql, /CREATE TABLE admin_role_permissions/);
  assert.match(sql, /CREATE TABLE user_admin_roles/);
  for (const perm of ADMIN_PERMISSIONS) {
    assert.ok(sql.includes(`'${perm}'`), `Missing permission ${perm} in migration`);
  }
  for (const roleId of Object.values(SYSTEM_ROLE_IDS)) {
    assert.ok(sql.includes(`'${roleId}'`), `Missing system role ${roleId} in migration`);
  }
  assert.match(sql, /AFTER INSERT OR DELETE ON user_roles/);
  assert.match(sql, /GRANT DELETE ON user_roles TO app_writer;/);
  assert.match(
    sql,
    /GRANT SELECT ON admin_roles, admin_role_permissions, user_admin_roles TO app_reader;/,
  );
  assert.match(
    sql,
    /GRANT INSERT, UPDATE, DELETE ON admin_roles, admin_role_permissions, user_admin_roles TO app_writer;/,
  );
  for (const table of [
    'ai_runtime_settings',
    'admin_roles',
    'admin_role_permissions',
    'user_admin_roles',
  ]) {
    assert.ok(expectedPublicTables.includes(table), `Missing ${table} in expectedPublicTables`);
  }
});

test('actor permission helpers enforce fail-closed admin checks and subset checks', () => {
  const financeActor = makeActor(
    '00000000-0000-4000-8000-000000000011',
    ['admin'],
    ['dashboard.view', 'billing.view'],
  );
  const nonAdminWithStalePerms = makeActor(
    '00000000-0000-4000-8000-000000000012',
    ['teacher'],
    ['dashboard.view'],
  );
  const emptyAdmin = makeActor('00000000-0000-4000-8000-000000000013', ['admin'], []);

  assert.equal(hasPermission(financeActor, 'billing.view'), true);
  assert.equal(hasPermission(financeActor, 'rbac.manage'), false);
  assert.equal(hasAnyPermission(financeActor, 'rbac.manage', 'billing.view'), true);
  assert.equal(hasAnyPermission(emptyAdmin, 'dashboard.view'), false);

  assert.equal(isAdminWithPermission(financeActor, 'billing.view'), true);
  assert.equal(isAdminWithPermission(nonAdminWithStalePerms, 'dashboard.view'), false);
  assert.equal(isAdminWithAnyPermission(nonAdminWithStalePerms, 'dashboard.view'), false);

  requirePermission(financeActor, 'billing.view');
  requireAnyPermission(financeActor, 'rbac.manage', 'billing.view');
  assert.throws(() => requirePermission(financeActor, 'rbac.manage'), appError(403, 'FORBIDDEN'));
  assert.throws(
    () => requirePermission(nonAdminWithStalePerms, 'dashboard.view'),
    appError(403, 'FORBIDDEN'),
  );
  assert.throws(
    () => requireAnyPermission(emptyAdmin, 'dashboard.view'),
    appError(403, 'FORBIDDEN'),
  );

  assert.equal(isPermissionSubset(['billing.view'], financeActor.permissions), true);
  assert.equal(
    isPermissionSubset(['billing.view', 'rbac.manage'], financeActor.permissions),
    false,
  );
});

test('SessionRepository.actor hydrates permissions fail-closed', async () => {
  let capturedSql = '';
  const emptyRepo = new SessionRepository({
    query: async (sql: string) => {
      capturedSql = sql;
      return {
        rows: [
          {
            id: '00000000-0000-4000-8000-000000000020',
            email: 'admin@example.invalid',
            display_name: 'Admin No Roles',
            must_change_password: false,
            session_id: '00000000-0000-4000-8000-000000000021',
            csrf_token_hash: '0'.repeat(64),
            csrf_nonce: null,
            roles: ['admin'],
            permissions: undefined,
          },
        ],
        rowCount: 1,
      };
    },
  } as never);
  const actor = await emptyRepo.actor('hash', new Date());
  assert.ok(actor);
  assert.deepEqual(actor.permissions, []);
  assert.match(capturedSql, /FROM user_admin_roles uar/);
  assert.match(capturedSql, /JOIN admin_role_permissions arp ON arp\.role_id=uar\.role_id/);
  assert.match(capturedSql, /ur\.role='admin'/);
});

test('identity & RBAC input schemas enforce strict validation and keep patchUserInput rejecting roles', () => {
  assert.equal(patchUserInput.safeParse({ version: 1, roles: ['admin'] }).success, false);
  assert.equal(
    createUserInput.safeParse({
      email: 'a@example.com',
      display_name: 'User',
      roles: ['student'],
      admin_role_ids: [SUPER_ADMIN_ROLE_ID],
      temporary_password: 'unit-password-012345',
    }).success,
    false,
  );
  assert.equal(
    createUserInput.safeParse({
      email: 'a@example.com',
      display_name: 'Admin',
      roles: ['admin'],
      admin_role_ids: [],
      temporary_password: 'unit-password-012345',
    }).success,
    false,
  );
  assert.equal(
    updateUserRolesInput.safeParse({
      version: 1,
      reason: 'Need either roles or admin_role_ids',
    }).success,
    false,
  );
  assert.equal(
    updateUserRolesInput.safeParse({
      version: 1,
      roles: ['teacher'],
      admin_role_ids: [SUPER_ADMIN_ROLE_ID],
      reason: 'Mismatch',
    }).success,
    false,
  );
  assert.equal(
    updateUserRolesInput.safeParse({
      version: 1,
      roles: ['admin'],
      admin_role_ids: [],
      reason: 'Empty admin roles',
    }).success,
    false,
  );
  assert.equal(
    createAdminRoleInput.safeParse({
      slug: 'Invalid-Slug',
      name: 'Role',
      permissions: ['dashboard.view'],
    }).success,
    false,
  );
  assert.equal(
    createAdminRoleInput.safeParse({
      slug: 'valid_role',
      name: 'Role',
      permissions: [],
    }).success,
    false,
  );
  assert.equal(updateAdminRoleInput.safeParse({ version: 1 }).success, false);
  assert.equal(parse(deleteAdminRoleQuery, { version: '3' }).version, 3);
  assert.equal(
    userOutput.safeParse({
      id: '00000000-0000-4000-8000-000000000001',
      email: 'admin@example.invalid',
      display_name: 'Admin',
      status: 'active',
      must_change_password: false,
      version: 1,
      created_at: '2026-11-26T10:00:00.000Z',
      roles: ['admin'],
      permissions: ['dashboard.view'],
      admin_roles: [{ id: SYSTEM_ROLE_IDS.auditor, slug: 'auditor', name: 'Kiểm toán viên' }],
    }).success,
    true,
  );
});

function createRbacHarness(initialRoles: AdminRoleRow[]) {
  const roles = new Map<string, AdminRoleRow>(initialRoles.map((role) => [role.id, role]));
  const audits: Array<{ action: string; entityId: string | null; metadata: unknown }> = [];
  const fakeTx = {
    query: async (sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('INSERT INTO audit_events')) {
        audits.push({
          action: String(values[2]),
          entityId: (values[4] as string | null) ?? null,
          metadata: JSON.parse(String(values[6])),
        });
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const fakeDb = {
    transaction: async <T>(work: (tx: typeof fakeTx) => Promise<T>) => work(fakeTx),
  };
  const fakeRepo = {
    listRoles: async () => [...roles.values()],
    lock: async (_tx: unknown, roleId: string) => roles.get(roleId),
    create: async (
      _tx: unknown,
      input: {
        id: string;
        slug: string;
        name: string;
        description: string;
        permissions: readonly AdminPermission[];
        now: Date;
      },
    ) => {
      for (const existing of roles.values()) {
        if (existing.slug === input.slug) {
          throw { code: '23505', constraint: 'admin_roles_slug_key' };
        }
      }
      const row: AdminRoleRow = {
        id: input.id,
        slug: input.slug,
        name: input.name,
        description: input.description,
        is_system: false,
        permissions: [...input.permissions],
        assigned_user_count: 0,
        version: 1,
        created_at: input.now.toISOString(),
        updated_at: input.now.toISOString(),
      };
      roles.set(row.id, row);
      return row;
    },
    update: async (
      _tx: unknown,
      input: {
        id: string;
        name: string;
        description: string;
        permissions?: readonly AdminPermission[];
        now: Date;
      },
    ) => {
      const existing = roles.get(input.id);
      if (!existing) throw new Error(`Missing role ${input.id}`);
      const updated: AdminRoleRow = {
        ...existing,
        name: input.name,
        description: input.description,
        permissions: input.permissions ? [...input.permissions] : existing.permissions,
        version: existing.version + 1,
        updated_at: input.now.toISOString(),
      };
      roles.set(updated.id, updated);
      return updated;
    },
    delete: async (_tx: unknown, roleId: string) => {
      roles.delete(roleId);
    },
  };
  const service = new RbacService(fakeDb as never, fakeRepo as never, new FixedClock());
  return { service, roles, audits };
}

test('RbacService enforces permissions, subset escalation, system immutability, slug conflict and role-in-use', async () => {
  const customRoleId = '00000000-0000-4000-8000-000000000101';
  const usedRoleId = '00000000-0000-4000-8000-000000000102';
  const highRoleId = '00000000-0000-4000-8000-000000000103';
  const { service, audits } = createRbacHarness([
    {
      id: SUPER_ADMIN_ROLE_ID,
      slug: 'super_admin',
      name: 'Quản trị tối cao',
      description: 'System',
      is_system: true,
      permissions: [...ADMIN_PERMISSIONS],
      assigned_user_count: 1,
      version: 1,
      created_at: '2026-11-26T00:00:00.000Z',
      updated_at: '2026-11-26T00:00:00.000Z',
    },
    {
      id: customRoleId,
      slug: 'custom_ops',
      name: 'Custom Ops',
      description: '',
      is_system: false,
      permissions: ['dashboard.view', 'scheduling.view'],
      assigned_user_count: 0,
      version: 1,
      created_at: '2026-11-26T00:00:00.000Z',
      updated_at: '2026-11-26T00:00:00.000Z',
    },
    {
      id: usedRoleId,
      slug: 'used_role',
      name: 'Used Role',
      description: '',
      is_system: false,
      permissions: ['dashboard.view'],
      assigned_user_count: 2,
      version: 1,
      created_at: '2026-11-26T00:00:00.000Z',
      updated_at: '2026-11-26T00:00:00.000Z',
    },
    {
      id: highRoleId,
      slug: 'high_role',
      name: 'High Role',
      description: '',
      is_system: false,
      permissions: ['dashboard.view', 'ai.settings.manage'],
      assigned_user_count: 0,
      version: 1,
      created_at: '2026-11-26T00:00:00.000Z',
      updated_at: '2026-11-26T00:00:00.000Z',
    },
  ]);

  const superAdmin = makeActor(
    '00000000-0000-4000-8000-000000000001',
    ['admin'],
    ADMIN_PERMISSIONS,
  );
  const delegatedAdmin = makeActor(
    '00000000-0000-4000-8000-000000000002',
    ['admin'],
    ['dashboard.view', 'rbac.manage', 'scheduling.view'],
  );
  const viewerOnly = makeActor('00000000-0000-4000-8000-000000000003', ['admin'], ['users.view']);
  const billingOnly = makeActor(
    '00000000-0000-4000-8000-000000000004',
    ['admin'],
    ['billing.view'],
  );

  assert.equal(service.listPermissions(viewerOnly).items.length, 18);
  assert.equal((await service.listRoles(viewerOnly)).items.length, 4);
  assert.throws(() => service.listPermissions(billingOnly), appError(403, 'FORBIDDEN'));
  await assert.rejects(() => service.listRoles(billingOnly), appError(403, 'FORBIDDEN'));
  await assert.rejects(
    () =>
      service.createRole(viewerOnly, {
        slug: 'no_perm',
        name: 'No Perm',
        description: '',
        permissions: ['dashboard.view'],
      }),
    appError(403, 'FORBIDDEN'),
  );

  // Privilege escalation on createRole
  await assert.rejects(
    () =>
      service.createRole(delegatedAdmin, {
        slug: 'escalate',
        name: 'Escalate',
        description: '',
        permissions: ['dashboard.view', 'ai.settings.manage'],
      }),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );

  // Duplicate slug conflict
  await assert.rejects(
    () =>
      service.createRole(delegatedAdmin, {
        slug: 'custom_ops',
        name: 'Dup',
        description: '',
        permissions: ['dashboard.view'],
      }),
    appError(409, 'ROLE_SLUG_EXISTS'),
  );

  const created = await service.createRole(delegatedAdmin, {
    slug: 'junior_rbac',
    name: 'Junior RBAC',
    description: 'Scoped',
    permissions: ['dashboard.view', 'scheduling.view'],
  });
  assert.equal(created.slug, 'junior_rbac');
  assert.equal(audits.at(-1)?.action, 'rbac_role.created');

  // System role immutable on super_admin permissions change
  await assert.rejects(
    () =>
      service.updateRole(superAdmin, SUPER_ADMIN_ROLE_ID, {
        version: 1,
        permissions: ['dashboard.view'],
      }),
    appError(409, 'SYSTEM_ROLE_IMMUTABLE'),
  );

  // Privilege escalation on updating a role with higher permissions or adding unheld permissions
  await assert.rejects(
    () =>
      service.updateRole(delegatedAdmin, highRoleId, {
        version: 1,
        name: 'Tamper',
      }),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );
  await assert.rejects(
    () =>
      service.updateRole(delegatedAdmin, customRoleId, {
        version: 1,
        permissions: ['dashboard.view', 'billing.refunds.approve'],
      }),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );

  // Version conflict on updateRole
  await assert.rejects(
    () =>
      service.updateRole(delegatedAdmin, customRoleId, {
        version: 99,
        name: 'Stale',
      }),
    appError(409, 'VERSION_CONFLICT'),
  );

  // Delete guards: system role, privilege escalation, role in use, and happy path
  await assert.rejects(
    () => service.deleteRole(superAdmin, SUPER_ADMIN_ROLE_ID, 1),
    appError(409, 'SYSTEM_ROLE_IMMUTABLE'),
  );
  await assert.rejects(
    () => service.deleteRole(delegatedAdmin, highRoleId, 1),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );
  await assert.rejects(
    () => service.deleteRole(superAdmin, usedRoleId, 1),
    appError(409, 'ROLE_IN_USE'),
  );
  await service.deleteRole(delegatedAdmin, customRoleId, 1);
  assert.equal(audits.at(-1)?.action, 'rbac_role.deleted');
});

interface MockStoredUser {
  id: string;
  email: string;
  display_name: string;
  status: 'active' | 'blocked';
  must_change_password: boolean;
  version: number;
  created_at: string;
  password_hash: string;
  roles: Role[];
  adminRoleIds: string[];
}

function createUserHarness(
  initialUsers: MockStoredUser[],
  rolePerms: Record<string, AdminPermission[]>,
  roleMeta: Record<string, { slug: string; name: string }>,
) {
  const users = new Map<string, MockStoredUser>(initialUsers.map((u) => [u.id, u]));
  const audits: Array<{ action: string; entityId: string | null; metadata: unknown }> = [];
  const profileQueries: Array<{ sql: string; values: readonly unknown[] }> = [];

  const hydrate = (u: MockStoredUser): SafeUser & { password_hash: string } => {
    const isAdminUser = u.roles.includes('admin');
    const perms = isAdminUser
      ? [...new Set(u.adminRoleIds.flatMap((id) => rolePerms[id] ?? []))].sort()
      : [];
    const admin_roles = isAdminUser
      ? u.adminRoleIds.map((id) => ({
          id,
          slug: roleMeta[id]?.slug ?? id,
          name: roleMeta[id]?.name ?? id,
        }))
      : [];
    return {
      id: u.id,
      email: u.email,
      display_name: u.display_name,
      status: u.status,
      must_change_password: u.must_change_password,
      version: u.version,
      created_at: u.created_at,
      password_hash: u.password_hash,
      roles: [...u.roles],
      permissions: perms,
      admin_roles,
    };
  };

  const fakeTx = {
    query: async (sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('INSERT INTO audit_events')) {
        audits.push({
          action: String(values[2]),
          entityId: (values[4] as string | null) ?? null,
          metadata: JSON.parse(String(values[6])),
        });
      } else if (sql.includes('student_profiles') || sql.includes('teacher_profiles')) {
        profileQueries.push({ sql, values });
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const fakeDb = {
    transaction: async <T>(work: (tx: typeof fakeTx) => Promise<T>) => work(fakeTx),
  };
  const fakeUsersRepo = {
    find: async (id: string) => {
      const u = users.get(id);
      return u ? hydrate(u) : undefined;
    },
    lock: async (_tx: unknown, id: string) => {
      const u = users.get(id);
      return u ? hydrate(u) : undefined;
    },
    create: async (
      _tx: unknown,
      userId: string,
      email: string,
      name: string,
      hash: string,
      roles: readonly Role[],
      adminRoleIds: readonly string[],
    ) => {
      users.set(userId, {
        id: userId,
        email,
        display_name: name,
        status: 'active',
        must_change_password: true,
        version: 1,
        created_at: '2026-11-26T12:00:00.000Z',
        password_hash: hash,
        roles: [...roles],
        adminRoleIds: roles.includes('admin') ? [...adminRoleIds] : [],
      });
    },
    patch: async (_tx: unknown, userId: string, status: 'active' | 'blocked', name: string) => {
      const u = users.get(userId);
      if (!u) throw new Error(`Missing user ${userId}`);
      u.status = status;
      u.display_name = name;
      u.version += 1;
    },
    replaceRoles: async (
      _tx: unknown,
      userId: string,
      roles: readonly Role[],
      adminRoleIds: readonly string[],
    ) => {
      const u = users.get(userId);
      if (!u) throw new Error(`Missing user ${userId}`);
      u.roles = [...roles];
      u.adminRoleIds = roles.includes('admin') ? [...adminRoleIds] : [];
      u.version += 1;
    },
    hasOtherActiveSuperAdmin: async (_tx: unknown, userId: string) =>
      [...users.values()].some(
        (u) =>
          u.id !== userId &&
          u.status === 'active' &&
          u.roles.includes('admin') &&
          u.adminRoleIds.includes(SUPER_ADMIN_ROLE_ID),
      ),
    password: async (_tx: unknown, userId: string, hash: string, mustChange: boolean) => {
      const u = users.get(userId);
      if (!u) throw new Error(`Missing user ${userId}`);
      u.password_hash = hash;
      u.must_change_password = mustChange;
      u.version += 1;
    },
    list: async () => [...users.values()].map(hydrate),
  };
  const fakeSessions = {
    revokeForUser: async () => undefined,
  };
  const fakePasswords = {
    hash: async (pw: string) => `hashed:${pw}`,
  };
  const fakeRbac = {
    findPermissionsForRoleIds: async (_sql: unknown, roleIds: readonly string[]) => {
      const foundRoleIds = roleIds.filter((id) => id in rolePerms);
      const permissions = [...new Set(foundRoleIds.flatMap((id) => rolePerms[id] ?? []))].sort();
      return { foundRoleIds, permissions };
    },
  };
  const service = new UserService(
    fakeDb as never,
    fakeUsersRepo as never,
    fakeSessions as never,
    fakePasswords as never,
    new FixedClock(),
    makePagination(),
    fakeRbac as never,
  );
  return { service, users, audits, profileQueries };
}

test('UserService enforces RBAC privilege escalation, self-demotion, last active super_admin, and scoped list access', async () => {
  const superAdminId = '00000000-0000-4000-8000-000000000001';
  const delegatedId = '00000000-0000-4000-8000-000000000002';
  const userMgrOnlyId = '00000000-0000-4000-8000-000000000003';
  const studentId = '00000000-0000-4000-8000-000000000004';
  const financeRoleId = SYSTEM_ROLE_IDS.finance_admin;
  const auditorRoleId = SYSTEM_ROLE_IDS.auditor;

  const rolePerms: Record<string, AdminPermission[]> = {
    [SUPER_ADMIN_ROLE_ID]: [...ADMIN_PERMISSIONS],
    [financeRoleId]: [
      'dashboard.view',
      'billing.view',
      'billing.manage',
      'billing.refunds.approve',
    ],
    [auditorRoleId]: ['dashboard.view', 'users.view'],
  };
  const roleMeta = {
    [SUPER_ADMIN_ROLE_ID]: { slug: 'super_admin', name: 'Quản trị tối cao' },
    [financeRoleId]: { slug: 'finance_admin', name: 'Kế toán & Tài chính' },
    [auditorRoleId]: { slug: 'auditor', name: 'Kiểm toán viên' },
  };

  const { service, audits, profileQueries } = createUserHarness(
    [
      {
        id: superAdminId,
        email: 'super@example.invalid',
        display_name: 'Super Admin',
        status: 'active',
        must_change_password: false,
        version: 1,
        created_at: '2026-11-26T10:00:00.000Z',
        password_hash: 'h',
        roles: ['admin'],
        adminRoleIds: [SUPER_ADMIN_ROLE_ID],
      },
      {
        id: delegatedId,
        email: 'delegated@example.invalid',
        display_name: 'Delegated Admin',
        status: 'active',
        must_change_password: false,
        version: 1,
        created_at: '2026-11-26T10:00:00.000Z',
        password_hash: 'h',
        roles: ['admin'],
        adminRoleIds: [auditorRoleId],
      },
      {
        id: studentId,
        email: 'student@example.invalid',
        display_name: 'Student',
        status: 'active',
        must_change_password: false,
        version: 1,
        created_at: '2026-11-26T10:00:00.000Z',
        password_hash: 'h',
        roles: ['student'],
        adminRoleIds: [],
      },
    ],
    rolePerms,
    roleMeta,
  );

  const superAdmin = makeActor(superAdminId, ['admin'], ADMIN_PERMISSIONS);
  const delegated = makeActor(
    delegatedId,
    ['admin'],
    ['dashboard.view', 'users.view', 'users.manage', 'rbac.manage'],
  );
  const userMgrOnly = makeActor(userMgrOnlyId, ['admin'], ['users.manage']);
  const academicViewer = makeActor(
    '00000000-0000-4000-8000-000000000005',
    ['admin'],
    ['academics.view'],
  );

  // create: creating admin requires rbac.manage and subset permissions
  await assert.rejects(
    () =>
      service.create(userMgrOnly, {
        email: 'newadmin@example.invalid',
        display_name: 'New Admin',
        roles: ['admin'],
        temporary_password: 'unit-password-012345',
      }),
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    () =>
      service.create(delegated, {
        email: 'newsuper@example.invalid',
        display_name: 'New Super',
        roles: ['admin'],
        temporary_password: 'unit-password-012345',
      }),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );
  await assert.rejects(
    () =>
      service.create(delegated, {
        email: 'newfin@example.invalid',
        display_name: 'New Fin',
        roles: ['admin'],
        admin_role_ids: [financeRoleId],
        temporary_password: 'unit-password-012345',
      }),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );
  const createdScoped = await service.create(delegated, {
    email: 'newauditor@example.invalid',
    display_name: 'New Auditor',
    roles: ['admin'],
    admin_role_ids: [auditorRoleId],
    temporary_password: 'unit-password-012345',
  });
  assert.deepEqual(createdScoped.permissions, ['dashboard.view', 'users.view']);

  // patch & resetPassword: cannot mutate higher-privilege user (superAdmin)
  await assert.rejects(
    () => service.patch(delegated, superAdminId, { version: 1, display_name: 'Hacked' }),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );
  await assert.rejects(
    () =>
      service.resetPassword(
        delegated,
        superAdminId,
        'unit-password-012345',
        1,
        'Reset super admin',
      ),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );

  // patch: cannot block last active super_admin
  await assert.rejects(
    () => service.patch(superAdmin, superAdminId, { version: 1, status: 'blocked' }),
    appError(409, 'LAST_ACTIVE_ADMIN'),
  );

  // updateRoles: privilege escalation against target or new roles
  await assert.rejects(
    () =>
      service.updateRoles(delegated, superAdminId, {
        version: 1,
        admin_role_ids: [auditorRoleId],
        reason: 'Demote super',
      }),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );
  await assert.rejects(
    () =>
      service.updateRoles(delegated, studentId, {
        version: 1,
        roles: ['student', 'admin'],
        admin_role_ids: [financeRoleId],
        reason: 'Escalate student',
      }),
    appError(403, 'PRIVILEGE_ESCALATION'),
  );

  // updateRoles: self-demotion guard
  await assert.rejects(
    () =>
      service.updateRoles(delegated, delegatedId, {
        version: 1,
        roles: ['teacher'],
        reason: 'Drop admin',
      }),
    appError(409, 'SELF_PERMISSION_DEMOTION'),
  );
  await assert.rejects(
    () =>
      service.updateRoles(delegated, delegatedId, {
        version: 1,
        admin_role_ids: [auditorRoleId],
        reason: 'Drop own rbac.manage',
      }),
    appError(409, 'SELF_PERMISSION_DEMOTION'),
  );

  // updateRoles: last active super_admin guard
  await assert.rejects(
    () =>
      service.updateRoles(superAdmin, superAdminId, {
        version: 1,
        admin_role_ids: [financeRoleId],
        reason: 'Drop super admin',
      }),
    appError(409, 'SELF_PERMISSION_DEMOTION'),
  );
  // Add a second actor with super_admin permissions (different userId) trying to demote the sole DB super_admin
  const secondSuperActor = makeActor(
    '00000000-0000-4000-8000-000000000099',
    ['admin'],
    ADMIN_PERMISSIONS,
  );
  await assert.rejects(
    () =>
      service.updateRoles(secondSuperActor, superAdminId, {
        version: 1,
        admin_role_ids: [financeRoleId],
        reason: 'Demote sole super admin',
      }),
    appError(409, 'LAST_ACTIVE_ADMIN'),
  );

  // updateRoles: happy path promotes student to teacher + scoped admin and runs ON CONFLICT DO NOTHING profiles
  const promoted = await service.updateRoles(delegated, studentId, {
    version: 1,
    roles: ['student', 'teacher', 'admin'],
    admin_role_ids: [auditorRoleId],
    reason: 'Grant auditor and teacher',
  });
  assert.deepEqual(promoted.roles, ['student', 'teacher', 'admin']);
  assert.deepEqual(promoted.permissions, ['dashboard.view', 'users.view']);
  assert.equal(audits.at(-1)?.action, 'user.roles_updated');
  assert.ok(
    profileQueries.some((q) => q.sql.includes('ON CONFLICT (user_id) DO NOTHING')),
    'Expected createRoleProfiles ON CONFLICT DO NOTHING',
  );

  // list & detail scoping
  await assert.rejects(() => service.detail(academicViewer, studentId), appError(403, 'FORBIDDEN'));
  await assert.rejects(
    () => service.list(academicViewer, { limit: 20 }),
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    () => service.list(academicViewer, { role: 'admin', limit: 20 }),
    appError(403, 'FORBIDDEN'),
  );
  const teachersPage = await service.list(academicViewer, { role: 'teacher', limit: 20 });
  assert.ok(teachersPage.items.length >= 1);
  const studentsPage = await service.list(academicViewer, { role: 'student', limit: 20 });
  assert.ok(studentsPage.items.length >= 1);
});
