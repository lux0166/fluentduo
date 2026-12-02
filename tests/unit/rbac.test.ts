import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { parse } from '../../apps/api/src/bootstrap/input';
import { userOutput } from '../../apps/api/src/bootstrap/output-schemas';
import { enrollmentQuery } from '../../apps/api/src/modules/academics/academics.dto';
import { enrollmentFor } from '../../apps/api/src/modules/academics/academics.public';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { DashboardService } from '../../apps/api/src/modules/admin/dashboard.service';
import { AdmissionsService } from '../../apps/api/src/modules/admissions/admissions.service';
import { AiSettingsService } from '../../apps/api/src/modules/ai/application/ai-settings.service';
import { AiService } from '../../apps/api/src/modules/ai/application/ai.service';
import { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { AiSettingsRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-settings.repository';
import { AuditService } from '../../apps/api/src/modules/audit/audit.service';
import { LearningHistoryService } from '../../apps/api/src/modules/audit/learning-history.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import {
  PaymentOrdersService,
  canCancelPaymentOrder,
  toPaymentOrderDto,
} from '../../apps/api/src/modules/billing/payment-orders.service';
import { RefundsService } from '../../apps/api/src/modules/billing/refunds.service';
import { WebhookReconciliationService } from '../../apps/api/src/modules/billing/webhook-reconciliation.service';
import { RbacService } from '../../apps/api/src/modules/identity/application/rbac.service';
import { UserService } from '../../apps/api/src/modules/identity/application/user.service';
import type { AdminRoleRow } from '../../apps/api/src/modules/identity/infrastructure/rbac.repository';
import { SessionRepository } from '../../apps/api/src/modules/identity/infrastructure/session.repository';
import type { SafeUser } from '../../apps/api/src/modules/identity/infrastructure/user.repository';
import { QualityService } from '../../apps/api/src/modules/learning/application/quality.service';
import { LessonStateService } from '../../apps/api/src/modules/scheduling/lesson-state.service';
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
import { MemoryThrottleStore } from '../../apps/api/src/shared/authorization/throttle-store';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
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

test('ADMIN_PERMISSIONS and ADMIN_PERMISSION_CATALOG define all 23 permissions and 3 sensitive flags', () => {
  assert.equal(ADMIN_PERMISSIONS.length, 23);
  assert.equal(new Set(ADMIN_PERMISSIONS).size, 23);
  assert.equal(ADMIN_PERMISSION_CATALOG.length, 23);
  assert.ok(ADMIN_PERMISSIONS.includes('support.view'));
  assert.ok(ADMIN_PERMISSIONS.includes('support.manage'));
  assert.ok(ADMIN_PERMISSIONS.includes('payroll.manage'));
  assert.ok(ADMIN_PERMISSIONS.includes('settings.manage'));
  assert.ok(ADMIN_PERMISSIONS.includes('notifications.broadcast'));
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

test('migration 0038_admin_rbac.sql, 0054_direct_messaging_and_support_tickets.sql, 0057_teacher_payroll_cycles.sql, 0061_platform_settings_broadcasts_and_rubric_crud.sql and expectedPublicTables include RBAC schema, triggers, backfill and grants', () => {
  const sql = readFileSync(resolve('database/migrations/0038_admin_rbac.sql'), 'utf8');
  const supportSql = readFileSync(
    resolve('database/migrations/0054_direct_messaging_and_support_tickets.sql'),
    'utf8',
  );
  const payrollSql = readFileSync(
    resolve('database/migrations/0057_teacher_payroll_cycles.sql'),
    'utf8',
  );
  const opsSettingsSql = readFileSync(
    resolve('database/migrations/0061_platform_settings_broadcasts_and_rubric_crud.sql'),
    'utf8',
  );
  assert.match(sql, /CREATE TABLE admin_roles/);
  assert.match(sql, /CREATE TABLE admin_role_permissions/);
  assert.match(sql, /CREATE TABLE user_admin_roles/);
  for (const perm of ADMIN_PERMISSIONS) {
    assert.ok(
      sql.includes(`'${perm}'`) ||
        supportSql.includes(`'${perm}'`) ||
        payrollSql.includes(`'${perm}'`) ||
        opsSettingsSql.includes(`'${perm}'`),
      `Missing permission ${perm} in migrations`,
    );
  }
  assert.ok(supportSql.includes(`'${SYSTEM_ROLE_IDS.super_admin}', 'support.view'`));
  assert.ok(supportSql.includes(`'${SYSTEM_ROLE_IDS.super_admin}', 'support.manage'`));
  assert.ok(supportSql.includes(`'${SYSTEM_ROLE_IDS.operations_admin}', 'support.view'`));
  assert.ok(supportSql.includes(`'${SYSTEM_ROLE_IDS.operations_admin}', 'support.manage'`));
  assert.ok(payrollSql.includes(`'${SYSTEM_ROLE_IDS.super_admin}', 'payroll.manage'`));
  assert.ok(payrollSql.includes(`'${SYSTEM_ROLE_IDS.finance_admin}', 'payroll.manage'`));
  assert.ok(opsSettingsSql.includes(`'${SYSTEM_ROLE_IDS.super_admin}', 'settings.manage'`));
  assert.ok(opsSettingsSql.includes(`'${SYSTEM_ROLE_IDS.super_admin}', 'notifications.broadcast'`));
  assert.ok(
    opsSettingsSql.includes(`'${SYSTEM_ROLE_IDS.operations_admin}', 'notifications.broadcast'`),
  );
  for (const roleId of Object.values(SYSTEM_ROLE_IDS)) {
    assert.ok(sql.includes(`'${roleId}'`), `Missing system role ${roleId} in migration`);
  }
  assert.match(
    sql,
    /LOCK TABLE user_roles IN SHARE ROW EXCLUSIVE MODE;\s+INSERT INTO user_admin_roles/,
  );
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
    'chat_threads',
    'chat_messages',
    'support_tickets',
    'support_ticket_messages',
    'payroll_runs',
    'payroll_items',
    'platform_settings',
    'admin_broadcasts',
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

function createRbacHarness(
  initialRoles: AdminRoleRow[],
  assignments: Record<string, string[]> = {},
) {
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
    listUserPermissionsExcludingRole: async (
      _tx: unknown,
      userId: string,
      excludedRoleId: string,
    ) => {
      const assignedIds = assignments[userId] ?? [];
      const hasRole = assignedIds.includes(excludedRoleId);
      const otherPermissions = [
        ...new Set(
          assignedIds
            .filter((roleId) => roleId !== excludedRoleId)
            .flatMap((roleId) => roles.get(roleId)?.permissions ?? []),
        ),
      ];
      return { hasRole, otherPermissions };
    },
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

  assert.equal(service.listPermissions(viewerOnly).items.length, 23);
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
      {
        adminRoleIds = [],
        mustChangePassword = true,
      }: {
        adminRoleIds?: readonly string[];
        mustChangePassword?: boolean;
      } = {},
    ) => {
      users.set(userId, {
        id: userId,
        email,
        display_name: name,
        status: 'active',
        must_change_password: mustChangePassword,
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

const makeConfig = () =>
  new AppConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/fluentduo_test',
    APP_ORIGIN: 'https://test.example.invalid',
    CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
  });

function createFakeIdem(
  sql: { query: (q: string, values?: readonly unknown[]) => Promise<unknown> } = {
    query: async () => ({ rows: [], rowCount: 0 }),
  },
) {
  return {
    execute: async (
      _actor: Actor,
      _operation: string,
      _key: unknown,
      _payload: unknown,
      work: (tx: typeof sql) => Promise<{
        status: number;
        body: unknown;
      }>,
    ) => work(sql),
  } as unknown as Idempotency;
}

test('DashboardService.overview enforces dashboard.view at entry and inside FOR SHARE DB transaction', async () => {
  const capturedSql: string[] = [];
  let allowInDb = true;
  const fakeTx = {
    query: async (sql: string) => {
      capturedSql.push(sql);
      if (sql.includes('FOR SHARE OF u, r')) {
        return { rows: allowInDb ? [{ id: 'u1' }] : [], rowCount: allowInDb ? 1 : 0 };
      }
      if (sql.includes('jsonb_build_object')) {
        return {
          rows: [
            {
              data: {
                counts: {
                  active_students: 0,
                  active_teachers: 0,
                  active_enrollments: 0,
                  active_courses: 0,
                },
                receipts: { amount_vnd: 0, count: 0 },
                refunds: { amount_vnd: 0, count: 0 },
                previous_period: {
                  from: '2026-11-25',
                  to: '2026-11-25',
                  receipts: { amount_vnd: 0, count: 0 },
                  refunds: { amount_vnd: 0, count: 0 },
                },
                lessons_summary: { completed: 0, scheduled: 0, no_show: 0, cancelled: 0 },
                series: [],
                bank_exceptions: 0,
                pending_refunds: { count: 0, items: [] },
                lessons_today: { count: 0, items: [] },
                overdue_lessons: { count: 0, items: [] },
                pending_payments: { count: 0, items: [] },
                admissions: { pending: 0, needs_information: 0 },
                low_credits: { count: 0, items: [] },
              },
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const service = new DashboardService(
    { transaction: async <T>(work: (tx: typeof fakeTx) => Promise<T>) => work(fakeTx) } as never,
    new FixedClock(),
  );
  const query = { from: '2026-11-26', to: '2026-11-26' };

  const billingOnly = makeActor(
    '00000000-0000-4000-8000-000000000201',
    ['admin'],
    ['billing.view'],
  );
  const dualStudentNoDash = makeActor(
    '00000000-0000-4000-8000-000000000202',
    ['admin', 'student'],
    ['billing.view'],
  );
  const dashViewer = makeActor(
    '00000000-0000-4000-8000-000000000203',
    ['admin'],
    ['dashboard.view'],
  );

  await assert.rejects(() => service.overview(billingOnly, query), appError(403, 'FORBIDDEN'));
  await assert.rejects(
    () => service.overview(dualStudentNoDash, query),
    appError(403, 'FORBIDDEN'),
  );
  assert.equal(capturedSql.length, 0);

  const ok = await service.overview(dashViewer, query);
  assert.equal(ok.today, '2026-11-26');
  assert.match(capturedSql[0] ?? '', /FOR SHARE OF u, r/);
  assert.match(capturedSql[0] ?? '', /arp\.permission='dashboard\.view'/);

  allowInDb = false;
  await assert.rejects(() => service.overview(dashViewer, query), appError(403, 'FORBIDDEN'));
});

test('enrollmentFor and AcademicsService enforce cross-domain reads and prevent dual-role bypass', async () => {
  const ownStudentId = '00000000-0000-4000-8000-000000000301';
  const otherStudentId = '00000000-0000-4000-8000-000000000302';
  const mentorId = '00000000-0000-4000-8000-000000000303';
  const ownEnrollmentId = '00000000-0000-4000-8000-000000000311';
  const otherEnrollmentId = '00000000-0000-4000-8000-000000000312';

  const makeEnrollmentRow = (id: string, student_id: string) => ({
    id,
    student_id,
    mentor_id: mentorId,
    course_id: '00000000-0000-4000-8000-000000000320',
    course_title_snapshot: 'IELTS',
    package_units_snapshot: 10,
    agreed_price_vnd: 5000000,
    onboarding_policy_snapshot: 'flexible' as const,
    onboarding_status: 'not_applicable' as const,
    status: 'active' as const,
    version: 1,
    created_at: new Date('2026-11-26T00:00:00Z'),
  });

  const sql = {
    query: async (_q: string, values: readonly unknown[] = []) => {
      const id = String(values[0]);
      if (id === ownEnrollmentId) {
        return { rows: [makeEnrollmentRow(ownEnrollmentId, ownStudentId)], rowCount: 1 };
      }
      if (id === otherEnrollmentId) {
        return { rows: [makeEnrollmentRow(otherEnrollmentId, otherStudentId)], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  for (const perm of [
    'academics.view',
    'academics.manage',
    'billing.view',
    'billing.manage',
    'scheduling.view',
    'scheduling.manage',
  ] as const) {
    const actor = makeActor('00000000-0000-4000-8000-000000000399', ['admin'], [perm]);
    const row = await enrollmentFor(sql as never, actor, otherEnrollmentId, 'read');
    assert.equal(row.id, otherEnrollmentId);
  }

  for (const perm of ['users.view', 'dashboard.view', 'ai.view', 'audit.view'] as const) {
    const actor = makeActor('00000000-0000-4000-8000-000000000399', ['admin'], [perm]);
    await assert.rejects(
      () => enrollmentFor(sql as never, actor, otherEnrollmentId, 'read'),
      appError(404, 'NOT_FOUND'),
    );
  }

  const dualStudentBillingView = makeActor(ownStudentId, ['admin', 'student'], ['billing.view']);
  await enrollmentFor(sql as never, dualStudentBillingView, otherEnrollmentId, 'read');
  await enrollmentFor(sql as never, dualStudentBillingView, otherEnrollmentId, 'billing');
  await assert.rejects(
    () => enrollmentFor(sql as never, dualStudentBillingView, otherEnrollmentId, 'academics_read'),
    appError(404, 'NOT_FOUND'),
  );
  const dualStudentSchedulingView = makeActor(
    ownStudentId,
    ['admin', 'student'],
    ['scheduling.view'],
  );
  await assert.rejects(
    () =>
      enrollmentFor(sql as never, dualStudentSchedulingView, otherEnrollmentId, 'academics_read'),
    appError(404, 'NOT_FOUND'),
  );
  await enrollmentFor(sql as never, dualStudentBillingView, ownEnrollmentId, 'academics_read');
  const adminAcademicsView = makeActor(
    '00000000-0000-4000-8000-000000000399',
    ['admin'],
    ['academics.view'],
  );
  await enrollmentFor(sql as never, adminAcademicsView, otherEnrollmentId, 'academics_read');
  const mentorActor = makeActor(mentorId, ['teacher']);
  await enrollmentFor(sql as never, mentorActor, otherEnrollmentId, 'academics_read');
  await assert.rejects(
    () => enrollmentFor(sql as never, dualStudentBillingView, otherEnrollmentId, 'book'),
    appError(404, 'NOT_FOUND'),
  );
  await enrollmentFor(sql as never, dualStudentBillingView, ownEnrollmentId, 'book');

  const academicsService = new AcademicsService(
    { transaction: async <T>(work: (tx: typeof sql) => Promise<T>) => work(sql) } as never,
    {
      createCourse: async () => ({ id: 'c1' }),
      enrollments: async () => ({ items: [], next_cursor: null }),
    } as never,
    createFakeIdem(sql),
  );
  const academicsViewer = makeActor(
    '00000000-0000-4000-8000-000000000398',
    ['admin'],
    ['academics.view'],
  );
  const usersViewer = makeActor('00000000-0000-4000-8000-000000000397', ['admin'], ['users.view']);
  await assert.rejects(
    () =>
      academicsService.createCourse(academicsViewer, {
        code: 'C1',
        title: 'Course',
        package_units: 10,
        price_vnd: 1000000,
      }),
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    async () => {
      await academicsService.patchEnrollment(academicsViewer, otherEnrollmentId, {
        version: 1,
        reason: 'Not allowed',
      });
    },
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    () => academicsService.enrollments(usersViewer, { limit: 20, role: 'admin', q: 'x' }),
    appError(403, 'FORBIDDEN'),
  );
  assert.deepEqual(
    (await academicsService.enrollments(academicsViewer, { limit: 20, role: 'admin', q: 'x' }))
      .items,
    [],
  );
});

test('Billing, PaymentOrders, WebhookReconciliation, and Refunds isolate billing.manage vs billing.refunds.approve and dual-role students', async () => {
  const ownStudentId = '00000000-0000-4000-8000-000000000401';
  const otherStudentId = '00000000-0000-4000-8000-000000000402';
  const ownEnrollmentId = '00000000-0000-4000-8000-000000000411';
  const otherEnrollmentId = '00000000-0000-4000-8000-000000000412';
  const ownPendingRefundId = '00000000-0000-4000-8000-000000000421';
  const ownApprovedRefundId = '00000000-0000-4000-8000-000000000422';
  const otherPendingRefundId = '00000000-0000-4000-8000-000000000423';
  const paymentId = '00000000-0000-4000-8000-000000000431';
  const eventId = '00000000-0000-4000-8000-000000000441';

  const makeEnr = (id: string, student_id: string) => ({
    id,
    student_id,
    mentor_id: '00000000-0000-4000-8000-000000000403',
    course_id: '00000000-0000-4000-8000-000000000404',
    course_title_snapshot: 'Course',
    package_units_snapshot: 10,
    agreed_price_vnd: 5000000,
    onboarding_policy_snapshot: 'flexible' as const,
    onboarding_status: 'not_applicable' as const,
    status: 'active' as const,
    version: 1,
    created_at: new Date('2026-11-26T00:00:00Z'),
  });

  const sql = {
    query: async (q: string, values: readonly unknown[] = []) => {
      if (q.includes('FROM enrollments e WHERE e.id=$1')) {
        const id = String(values[0]);
        if (id === ownEnrollmentId)
          return { rows: [makeEnr(ownEnrollmentId, ownStudentId)], rowCount: 1 };
        if (id === otherEnrollmentId)
          return { rows: [makeEnr(otherEnrollmentId, otherStudentId)], rowCount: 1 };
      }
      if (q.includes('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE')) {
        return { rows: [{ id: String(values[0]) }], rowCount: 1 };
      }
      if (q.includes('FROM credit_ledger_details')) {
        return {
          rows: [{ available: 10, lesson_reserved: 0, refund_held: 0, consumed: 0, refunded: 0 }],
          rowCount: 1,
        };
      }
      if (q.includes('FROM credit_entries')) {
        return { rows: [{ available: 10, reserved: 0, consumed: 0 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const fakeDb = {
    query: sql.query,
    transaction: async <T>(work: (tx: typeof sql) => Promise<T>) => work(sql),
  };

  const billingService = new BillingService(
    fakeDb as never,
    makePagination(),
    createFakeIdem(sql),
    {
      create: async () => ({ id: paymentId }),
      action: async () => ({ id: paymentId }),
    } as never,
  );
  const paymentOrdersService = new PaymentOrdersService(
    fakeDb as never,
    makePagination(),
    createFakeIdem(sql),
    new FixedClock(),
    makeConfig(),
    {
      create: async (_tx: unknown, input: { enrollment_id: string; credit_units: number }) => ({
        id: '00000000-0000-4000-8000-000000000450',
        enrollment_id: input.enrollment_id,
        created_by: ownStudentId,
        provider: 'vietqr_sandbox',
        order_code: 'FDTEST123456',
        bank_bin: '970436',
        account_number: '123456789',
        account_name: 'FLUENTDUO',
        amount_vnd: 1000000,
        credit_units: input.credit_units,
        status: 'pending' as const,
        payment_id: null,
        expires_at: '2026-11-27T00:00:00.000Z',
        paid_at: null,
        cancelled_at: null,
        version: 1,
        created_at: '2026-11-26T12:00:00.000Z',
      }),
    } as never,
  );
  const webhookService = new WebhookReconciliationService(
    fakeDb as never,
    makePagination(),
    createFakeIdem(sql),
    new FixedClock(),
    makeConfig(),
    {
      listEvents: async () => [],
    } as never,
  );

  const refundStore = new Map([
    [
      ownPendingRefundId,
      {
        id: ownPendingRefundId,
        enrollment_id: ownEnrollmentId,
        requested_by: ownStudentId,
        units: 1,
        amount_vnd: 500000,
        reason: 'Need refund',
        status: 'pending' as const,
        reviewed_by: null,
        reviewed_at: null,
        review_note: null,
        paid_by: null,
        paid_at: null,
        payout_reference: null,
        version: 1,
        created_at: '2026-11-26T10:00:00.000Z',
      },
    ],
    [
      ownApprovedRefundId,
      {
        id: ownApprovedRefundId,
        enrollment_id: ownEnrollmentId,
        requested_by: ownStudentId,
        units: 1,
        amount_vnd: 500000,
        reason: 'Approved',
        status: 'approved' as const,
        reviewed_by: 'admin',
        reviewed_at: '2026-11-26T11:00:00.000Z',
        review_note: 'ok',
        paid_by: null,
        paid_at: null,
        payout_reference: null,
        version: 1,
        created_at: '2026-11-26T10:00:00.000Z',
      },
    ],
    [
      otherPendingRefundId,
      {
        id: otherPendingRefundId,
        enrollment_id: otherEnrollmentId,
        requested_by: otherStudentId,
        units: 1,
        amount_vnd: 500000,
        reason: 'Other',
        status: 'pending' as const,
        reviewed_by: null,
        reviewed_at: null,
        review_note: null,
        paid_by: null,
        paid_at: null,
        payout_reference: null,
        version: 1,
        created_at: '2026-11-26T10:00:00.000Z',
      },
    ],
  ]);

  const refundsService = new RefundsService(
    fakeDb as never,
    makePagination(),
    createFakeIdem(sql),
    new FixedClock(),
    {
      findEnrollmentId: async (_tx: unknown, refundId: string) => {
        const row = refundStore.get(refundId);
        if (!row) throw new Error(`Missing refund ${refundId}`);
        return row.enrollment_id;
      },
      findById: async (_tx: unknown, refundId: string) => refundStore.get(refundId),
      markCancelled: async (_tx: unknown, refundId: string) => {
        const row = refundStore.get(refundId);
        if (!row) throw new Error(`Missing refund ${refundId}`);
        return {
          ...row,
          status: 'cancelled' as const,
          version: 2,
        };
      },
      markApproved: async (_tx: unknown, refundId: string) => {
        const row = refundStore.get(refundId);
        if (!row) throw new Error(`Missing refund ${refundId}`);
        return {
          ...row,
          status: 'approved' as const,
          version: 2,
        };
      },
      releaseLotsForRefund: async () => [],
      insertCreditMovement: async () => undefined,
      allocationsForRefunds: async () => new Map(),
    } as never,
  );

  const billingViewOnly = makeActor(
    '00000000-0000-4000-8000-000000000491',
    ['admin'],
    ['billing.view'],
  );
  const billingManageOnly = makeActor(
    '00000000-0000-4000-8000-000000000492',
    ['admin'],
    ['billing.manage'],
  );
  const refundApproverOnly = makeActor(
    '00000000-0000-4000-8000-000000000493',
    ['admin'],
    ['billing.refunds.approve'],
  );
  const dualStudentBillingViewer = makeActor(ownStudentId, ['admin', 'student'], ['billing.view']);

  // billing.view cannot mutate payments or webhooks
  await assert.rejects(
    async () => {
      await billingService.create(
        billingViewOnly,
        {
          enrollment_id: otherEnrollmentId,
          amount_vnd: 500000,
          credit_units: 1,
          method: 'cash',
          reference: 'R1',
        },
        'k1',
      );
    },
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    async () => {
      await webhookService.resolve(
        billingViewOnly,
        eventId,
        { action: 'ignore', reason: 'test', version: 1 },
        'k2',
      );
    },
    appError(403, 'FORBIDDEN'),
  );

  // billing.manage CAN mutate payments & view webhooks, CANNOT approve/reject/settle/uncertain/cancel refunds
  await billingService.create(
    billingManageOnly,
    {
      enrollment_id: otherEnrollmentId,
      amount_vnd: 500000,
      credit_units: 1,
      method: 'cash',
      reference: 'R2',
    },
    'k3',
  );
  const eventsPage = await webhookService.listEvents(billingManageOnly, { limit: 20 });
  assert.deepEqual(eventsPage.items, []);

  for (const fn of [
    async () => {
      await refundsService.approve(
        billingManageOnly,
        otherPendingRefundId,
        { version: 1, reason: 'ok' },
        'k4',
      );
    },
    async () => {
      await refundsService.reject(
        billingManageOnly,
        otherPendingRefundId,
        { version: 1, reason: 'no' },
        'k5',
      );
    },
    async () => {
      await refundsService.markUncertainTransfer(billingManageOnly, otherPendingRefundId, {
        version: 1,
        reason: 'check',
      });
    },
    async () => {
      await refundsService.settle(
        billingManageOnly,
        ownApprovedRefundId,
        { version: 1, payout_reference: 'PAY-1', reason: 'paid' },
        'k6',
      );
    },
    async () => {
      await refundsService.cancel(
        billingManageOnly,
        otherPendingRefundId,
        { version: 1, reason: 'x' },
        'k7',
      );
    },
  ]) {
    await assert.rejects(fn, appError(403, 'FORBIDDEN'));
  }

  // billing.refunds.approve CAN approve refunds even without billing.view, CANNOT create payments
  const approved = await refundsService.approve(
    refundApproverOnly,
    otherPendingRefundId,
    { version: 1, reason: 'Approved' },
    'k8',
  );
  assert.equal(approved.status, 200);
  await assert.rejects(
    async () => {
      await billingService.create(
        refundApproverOnly,
        {
          enrollment_id: otherEnrollmentId,
          amount_vnd: 500000,
          credit_units: 1,
          method: 'cash',
          reference: 'R3',
        },
        'k9',
      );
    },
    appError(403, 'FORBIDDEN'),
  );

  // Dual-role student + billing.view isolation
  await assert.rejects(
    async () => {
      await paymentOrdersService.create(
        dualStudentBillingViewer,
        { enrollment_id: otherEnrollmentId, credit_units: 2 },
        'k10',
      );
    },
    appError(404, 'NOT_FOUND'),
  );
  const ownOrder = await paymentOrdersService.create(
    dualStudentBillingViewer,
    { enrollment_id: ownEnrollmentId, credit_units: 2 },
    'k11',
  );
  assert.equal(ownOrder.status, 201);

  await assert.rejects(
    async () => {
      await refundsService.cancel(
        dualStudentBillingViewer,
        otherPendingRefundId,
        { version: 1, reason: 'Steal cancel' },
        'k12',
      );
    },
    appError(404, 'NOT_FOUND'),
  );
  await assert.rejects(
    async () => {
      await refundsService.cancel(
        dualStudentBillingViewer,
        ownApprovedRefundId,
        { version: 1, reason: 'Cancel approved as student' },
        'k13',
      );
    },
    appError(409, 'INVALID_STATE'),
  );
  const ownCancelled = await refundsService.cancel(
    dualStudentBillingViewer,
    ownPendingRefundId,
    { version: 1, reason: 'Changed mind' },
    'k14',
  );
  assert.equal(ownCancelled.status, 200);
});

test('AiSettingsService, AiService, AdmissionsService, AuditService, LearningHistoryService, QualityService, and LessonStateService enforce domain permissions', async () => {
  const ownStudentId = '00000000-0000-4000-8000-000000000501';
  const otherStudentId = '00000000-0000-4000-8000-000000000502';
  const enrollmentId = '00000000-0000-4000-8000-000000000511';
  const lessonId = '00000000-0000-4000-8000-000000000521';

  const aiSettingsDb = {
    query: async () => ({ rows: [], rowCount: 0 }),
    transaction: async <T>(
      work: (tx: { query: () => Promise<{ rows: never[]; rowCount: number }> }) => Promise<T>,
    ) => work({ query: async () => ({ rows: [], rowCount: 0 }) }),
  };
  const aiSettingsService = new AiSettingsService(
    aiSettingsDb as never,
    makeConfig(),
    new FixedClock(),
    createFakeIdem(),
    new AiSettingsRepository(),
    new MemoryThrottleStore(),
  );

  const aiNoSettings = makeActor(
    '00000000-0000-4000-8000-000000000591',
    ['admin'],
    ['ai.view', 'ai.manage'],
  );
  const aiSettingsMgr = makeActor(
    '00000000-0000-4000-8000-000000000592',
    ['admin'],
    ['ai.settings.manage'],
  );

  await assert.rejects(
    () => aiSettingsService.getAdminView(aiNoSettings),
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    () =>
      aiSettingsService.updateSettings(
        aiNoSettings,
        {
          version: 0,
          ai_enabled: true,
          execution_mode: 'fixture',
          provider: 'deterministic_fixture',
          api_url: null,
          model: 'm',
          daily_user_limit: 10,
          learner_daily_limit: 10,
          max_input_chars: 1000,
          max_audio_bytes: 102400,
          audio_mode: 'browser_only',
          consent_default: 'allowed',
          tts_model: null,
          tts_voice: null,
          tts_api_url: null,
          timeout_ms: 5000,
        },
        'k1',
      ),
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    () => aiSettingsService.resetSettings(aiNoSettings, { version: 0 }, 'k2'),
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    () => aiSettingsService.testConnection(aiNoSettings, {}),
    appError(403, 'FORBIDDEN'),
  );
  const settingsView = await aiSettingsService.getAdminView(aiSettingsMgr);
  assert.equal(settingsView.version, 0);

  const aiServiceDb = {
    query: async () => ({ rows: [], rowCount: 0 }),
    transaction: async <T>(
      work: (tx: { query: () => Promise<{ rows: never[]; rowCount: number }> }) => Promise<T>,
    ) => work({ query: async () => ({ rows: [], rowCount: 0 }) }),
  };
  const aiService = new AiService(
    aiServiceDb as never,
    makeConfig(),
    new FixedClock(),
    makePagination(),
    createFakeIdem(),
    {
      findEnrollment: async () => ({
        id: enrollmentId,
        student_id: otherStudentId,
        mentor_id: '00000000-0000-4000-8000-000000000503',
        status: 'active',
        target_description: 'Goal',
      }),
      findAiConsent: async () => null,
      hasOwnedAssignmentInEnrollment: async () => false,
    } as never,
    new AiProviderRegistry(makeConfig()),
    {} as never,
  );
  const aiViewer = makeActor('00000000-0000-4000-8000-000000000593', ['admin'], ['ai.view']);
  const dashOnly = makeActor('00000000-0000-4000-8000-000000000594', ['admin'], ['dashboard.view']);
  const consentView = await aiService.getConsent(aiViewer, enrollmentId);
  assert.equal(consentView.can_update, false);
  await assert.rejects(
    () => aiService.setConsent(aiViewer, enrollmentId, { allowed: false, version: 0 }, 'k3'),
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    () => aiService.listJobs(dashOnly, { limit: 20 }),
    appError(403, 'FORBIDDEN'),
  );

  const admissionsService = new AdmissionsService(
    { query: async () => ({ rows: [], rowCount: 0 }) } as never,
    makePagination(),
    {} as never,
    {} as never,
    {} as never,
  );
  const admissionsViewer = makeActor(
    '00000000-0000-4000-8000-000000000595',
    ['admin'],
    ['admissions.view'],
  );
  const academicsViewer = makeActor(
    '00000000-0000-4000-8000-000000000596',
    ['admin'],
    ['academics.view'],
  );
  assert.deepEqual((await admissionsService.list(admissionsViewer, { limit: 20 })).items, []);
  await assert.rejects(
    () => admissionsService.list(academicsViewer, { limit: 20 }),
    appError(403, 'FORBIDDEN'),
  );
  await assert.rejects(
    () =>
      admissionsService.decide(admissionsViewer, '00000000-0000-4000-8000-000000000599', {
        status: 'rejected',
        note: 'No',
        version: 1,
      }),
    appError(403, 'FORBIDDEN'),
  );

  const auditService = new AuditService({} as never, new FixedClock(), makePagination(), {
    list: async () => [],
  } as never);
  const auditViewer = makeActor('00000000-0000-4000-8000-000000000597', ['admin'], ['audit.view']);
  await assert.rejects(
    () => auditService.list(academicsViewer, { limit: 20 }),
    appError(403, 'FORBIDDEN'),
  );
  assert.deepEqual((await auditService.list(auditViewer, { limit: 20 })).items, []);

  const learningHistory = new LearningHistoryService(
    {
      query: async () => ({ rows: [{ id: enrollmentId }], rowCount: 1 }),
    } as never,
    new FixedClock(),
    makePagination(),
    { list: async () => [] } as never,
  );
  const billingViewer = makeActor(
    '00000000-0000-4000-8000-000000000598',
    ['admin'],
    ['billing.view'],
  );
  await assert.rejects(
    () => learningHistory.list(billingViewer, enrollmentId, { limit: 20 }),
    appError(403, 'FORBIDDEN'),
  );
  assert.deepEqual(
    (await learningHistory.list(auditViewer, enrollmentId, { limit: 20 })).items,
    [],
  );

  const lessonRow = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: otherStudentId,
    teacher_id: '00000000-0000-4000-8000-000000000503',
    availability_id: '00000000-0000-4000-8000-000000000531',
    starts_at: new Date('2026-11-27T10:00:00Z'),
    ends_at: new Date('2026-11-27T11:00:00Z'),
    status: 'completed' as const,
    lesson_kind: 'regular' as const,
    meeting_url: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: new Date('2026-11-27T11:00:00Z'),
    version: 1,
    created_at: new Date('2026-11-26T00:00:00Z'),
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
  };
  const qualityTx = {
    query: async (q: string) => {
      if (q.includes('FROM lesson_details')) return { rows: [lessonRow], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
  };
  const qualityService = new QualityService(
    {
      transaction: async <T>(work: (tx: typeof qualityTx) => Promise<T>) => work(qualityTx),
    } as never,
    new FixedClock(),
    {
      feedback: async () => ({
        lesson_id: lessonId,
        satisfaction: 5,
        content_fit: 5,
        comment: 'Great',
        created_at: '2026-11-27T12:00:00.000Z',
      }),
    } as never,
  );
  const dualStudentBilling = makeActor(ownStudentId, ['admin', 'student'], ['billing.view']);
  const qualityViewer = makeActor(
    '00000000-0000-4000-8000-000000000590',
    ['admin'],
    ['quality.view'],
  );
  await assert.rejects(
    () => qualityService.getFeedback(dualStudentBilling, lessonId),
    appError(404, 'NOT_FOUND'),
  );
  assert.equal((await qualityService.getFeedback(qualityViewer, lessonId)).satisfaction, 5);
  await assert.rejects(
    () =>
      qualityService.report(academicsViewer, {
        teacher_id: '00000000-0000-4000-8000-000000000503',
        from: '2026-11-01T00:00:00Z',
        to: '2026-11-26T00:00:00Z',
      }),
    appError(403, 'FORBIDDEN'),
  );

  const lessonStateService = new LessonStateService(
    {
      transaction: async <T>(work: (tx: typeof qualityTx) => Promise<T>) => work(qualityTx),
    } as never,
    createFakeIdem(),
    new FixedClock(),
    makeConfig(),
    { lock: async () => ({ id: lessonRow.availability_id }) } as never,
    {
      reference: async () => {
        throw new AppError(404, 'NOT_FOUND');
      },
    } as never,
    {} as never,
  );
  const dualStudentSchedViewer = makeActor(ownStudentId, ['admin', 'student'], ['scheduling.view']);
  await assert.rejects(
    async () => {
      await lessonStateService.cancel(
        dualStudentSchedViewer,
        lessonId,
        { reason: 'Cancel other', version: 1, accept_late_charge: false },
        'k15',
      );
    },
    appError(404, 'NOT_FOUND'),
  );
});

test('PR #23 fixes: quality.view teacher list, self-permission demotion guard, billing.refunds.approve visibility, can_cancel gating, and low_credits filter schema', async () => {
  const qualityReviewer = makeActor(
    '00000000-0000-4000-8000-000000000701',
    ['admin'],
    ['quality.view'],
  );
  let seenUserListRole: string | undefined;
  const teacherRow: SafeUser = {
    id: '00000000-0000-4000-8000-000000000702',
    email: 'teacher-q@example.invalid',
    display_name: 'Teacher Quality',
    roles: ['teacher'],
    admin_roles: [],
    permissions: [],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-11-26T00:00:00.000Z',
  };
  const userService = new UserService(
    { query: async () => ({ rows: [], rowCount: 0 }) } as never,
    {
      list: async (role?: Role) => {
        seenUserListRole = role;
        return [teacherRow];
      },
    } as never,
    {} as never,
    {} as never,
    new FixedClock(),
    makePagination(),
  );

  const teacherList = await userService.list(qualityReviewer, { role: 'teacher', limit: 20 });
  assert.equal(teacherList.items.length, 1);
  assert.equal(seenUserListRole, 'teacher');

  for (const query of [
    { role: 'student' as const, limit: 20 },
    { role: 'admin' as const, limit: 20 },
    { limit: 20 },
  ]) {
    await assert.rejects(
      () => userService.list(qualityReviewer, query),
      appError(403, 'FORBIDDEN'),
    );
  }

  // RbacService.updateRole prevents self-permission demotion when actor edits their own assigned role
  const selfActorId = '00000000-0000-4000-8000-000000000710';
  const roleAId = '00000000-0000-4000-8000-000000000711';
  const roleBId = '00000000-0000-4000-8000-000000000712';
  const { service: rbacService } = createRbacHarness(
    [
      {
        id: roleAId,
        slug: 'rbac_ops',
        name: 'RBAC Ops',
        description: '',
        is_system: false,
        permissions: ['rbac.manage', 'users.view', 'scheduling.view'],
        assigned_user_count: 1,
        version: 1,
        created_at: '2026-11-26T00:00:00.000Z',
        updated_at: '2026-11-26T00:00:00.000Z',
      },
      {
        id: roleBId,
        slug: 'sched_viewer',
        name: 'Schedule Viewer',
        description: '',
        is_system: false,
        permissions: ['scheduling.view'],
        assigned_user_count: 1,
        version: 1,
        created_at: '2026-11-26T00:00:00.000Z',
        updated_at: '2026-11-26T00:00:00.000Z',
      },
    ],
    { [selfActorId]: [roleAId, roleBId] },
  );
  const selfRbacActor = makeActor(
    selfActorId,
    ['admin'],
    ['rbac.manage', 'users.view', 'scheduling.view'],
  );

  // Removing users.view (not covered by roleB) -> 409 SELF_PERMISSION_DEMOTION
  await assert.rejects(
    () =>
      rbacService.updateRole(selfRbacActor, roleAId, {
        version: 1,
        permissions: ['rbac.manage'],
      }),
    appError(409, 'SELF_PERMISSION_DEMOTION'),
  );

  // Removing scheduling.view (still held via roleB) succeeds
  const updatedRoleA = await rbacService.updateRole(selfRbacActor, roleAId, {
    version: 1,
    permissions: ['rbac.manage', 'users.view'],
  });
  assert.deepEqual(updatedRoleA.permissions, ['rbac.manage', 'users.view']);

  // canCancelPaymentOrder & toPaymentOrderDto gate can_cancel strictly
  const ownStudentId = '00000000-0000-4000-8000-000000000720';
  const billingManager = makeActor(
    '00000000-0000-4000-8000-000000000721',
    ['admin'],
    ['billing.manage'],
  );
  const refundApprover = makeActor(
    '00000000-0000-4000-8000-000000000722',
    ['admin'],
    ['billing.refunds.approve'],
  );
  const ownerStudent = makeActor(ownStudentId, ['student']);
  const otherStudent = makeActor('00000000-0000-4000-8000-000000000723', ['student']);

  assert.equal(canCancelPaymentOrder(billingManager, ownStudentId), true);
  assert.equal(canCancelPaymentOrder(ownerStudent, ownStudentId), true);
  assert.equal(canCancelPaymentOrder(refundApprover, ownStudentId), false);
  assert.equal(canCancelPaymentOrder(otherStudent, ownStudentId), false);

  const baseOrderRow = {
    id: '00000000-0000-4000-8000-000000000724',
    enrollment_id: '00000000-0000-4000-8000-000000000725',
    created_by: ownStudentId,
    provider: 'vietqr_sandbox' as const,
    order_code: 'FDORDER01',
    bank_bin: '970436',
    account_number: '123456789',
    account_name: 'FLUENTDUO',
    amount_vnd: 500000,
    credit_units: 2,
    status: 'pending' as const,
    payment_id: null,
    expires_at: '2026-11-28T00:00:00.000Z',
    paid_at: null,
    cancelled_at: null,
    version: 1,
    created_at: '2026-11-26T00:00:00.000Z',
  };
  assert.equal(
    toPaymentOrderDto(baseOrderRow, canCancelPaymentOrder(refundApprover, ownStudentId)).can_cancel,
    false,
  );
  assert.equal(
    toPaymentOrderDto(baseOrderRow, canCancelPaymentOrder(billingManager, ownStudentId)).can_cancel,
    true,
  );
  assert.equal(toPaymentOrderDto({ ...baseOrderRow, status: 'paid' }, true).can_cancel, false);

  // PaymentOrdersService.quote allows billing.refunds.approve-only admins to read quotes
  const orderEnrollmentId = '00000000-0000-4000-8000-000000000726';
  const orderSql = {
    query: async (sql: string) => {
      if (sql.includes('FROM enrollments')) {
        return {
          rows: [
            {
              id: orderEnrollmentId,
              student_id: ownStudentId,
              mentor_id: '00000000-0000-4000-8000-000000000727',
              package_units_snapshot: 10,
              agreed_price_vnd: 2500000,
              status: 'active',
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const ordersService = new PaymentOrdersService(
    {
      query: orderSql.query,
      transaction: async <T>(work: (tx: typeof orderSql) => Promise<T>) => work(orderSql),
    } as never,
    makePagination(),
    {} as never,
    new FixedClock(),
    {
      env: {
        VIETQR_PROVIDER: 'sandbox',
        VIETQR_BANK_BIN: '970436',
        VIETQR_ACCOUNT_NUMBER: '123456',
        VIETQR_ACCOUNT_NAME: 'FLUENTDUO',
      },
    } as never,
    {} as never,
  );
  const quote = await ordersService.quote(refundApprover, orderEnrollmentId, 2);
  assert.equal(quote.available, true);
  assert.equal(quote.credit_units, 2);

  // enrollmentQuery parses low_credits boolean query parameter
  const parsedLow = parse(enrollmentQuery, { low_credits: 'true' });
  assert.equal(parsedLow.low_credits, true);

  // AcademicsService.enrollment and patchEnrollment return credits_available for academics-only admin
  const academicEnrollmentId = '00000000-0000-4000-8000-000000000730';
  const academicStudentId = '00000000-0000-4000-8000-000000000731';
  const academicMentorId = '00000000-0000-4000-8000-000000000732';
  const academicEnrollmentRow = {
    id: academicEnrollmentId,
    student_id: academicStudentId,
    mentor_id: academicMentorId,
    course_id: '00000000-0000-4000-8000-000000000733',
    course_title_snapshot: 'IELTS Core',
    package_units_snapshot: 10,
    agreed_price_vnd: 2500000,
    onboarding_policy_snapshot: 'flexible' as const,
    onboarding_status: 'not_applicable' as const,
    status: 'active' as const,
    version: 1,
    created_at: new Date('2026-11-26T00:00:00Z'),
  };
  const acadSql = {
    query: async (sql: string) => {
      if (sql.includes('FROM enrollments')) {
        return { rows: [academicEnrollmentRow], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const acadService = new AcademicsService(
    {
      query: acadSql.query,
      transaction: async <T>(work: (tx: typeof acadSql) => Promise<T>) => work(acadSql),
    } as never,
    {
      student: async () => ({
        user_id: academicStudentId,
        display_name: 'Học viên A',
        contact: null,
        target_description: 'Goal',
        timezone: 'Asia/Ho_Chi_Minh',
        weekly_study_goal_days: 4,
        version: 1,
      }),
      creditsAvailable: async () => 6,
      hasOutstandingLessons: async () => false,
      updateEnrollment: async () => ({
        ...academicEnrollmentRow,
        status: 'paused' as const,
        version: 2,
      }),
    } as never,
  );
  const academicsManager = makeActor(
    '00000000-0000-4000-8000-000000000734',
    ['admin'],
    ['academics.view', 'academics.manage'],
  );
  const detailView = await acadService.enrollment(academicsManager, academicEnrollmentId);
  assert.equal(detailView.credits_available, 6);
  assert.equal(detailView.student_display_name, 'Học viên A');
  const patchedView = await acadService.patchEnrollment(academicsManager, academicEnrollmentId, {
    status: 'paused',
    version: 1,
    reason: 'Temporary pause',
  });
  assert.equal(patchedView.credits_available, 6);
  assert.equal(patchedView.status, 'paused');
});
