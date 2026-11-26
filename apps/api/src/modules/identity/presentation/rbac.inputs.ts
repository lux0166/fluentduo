import { z } from 'zod';
import { id, instant, text, version } from '../../../bootstrap/input';
import { ADMIN_PERMISSIONS } from '../../../shared/authorization/permissions';

export const adminPermissionInput = z.enum(ADMIN_PERMISSIONS);

export const createAdminRoleInput = z
  .object({
    slug: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{1,63}$/),
    name: text(80),
    description: z.string().trim().max(300).default(''),
    permissions: z
      .array(adminPermissionInput)
      .min(1)
      .max(ADMIN_PERMISSIONS.length)
      .refine((permissions) => new Set(permissions).size === permissions.length),
  })
  .strict();

export const updateAdminRoleInput = z
  .object({
    version,
    name: text(80).optional(),
    description: z.string().trim().max(300).optional(),
    permissions: z
      .array(adminPermissionInput)
      .min(1)
      .max(ADMIN_PERMISSIONS.length)
      .refine((permissions) => new Set(permissions).size === permissions.length)
      .optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.name !== undefined ||
      input.description !== undefined ||
      input.permissions !== undefined,
  );

export const deleteAdminRoleQuery = z
  .object({
    version: z.coerce.number().int().min(1).max(2147483647),
  })
  .strict();

export const adminPermissionCatalogItemOutput = z
  .object({
    code: adminPermissionInput,
    group: z.enum(['overview', 'finance', 'academics', 'operations', 'system']),
    label: z.string(),
    description: z.string(),
    sensitive: z.boolean(),
  })
  .strict();

export const adminPermissionsListOutput = z
  .object({
    items: z.array(adminPermissionCatalogItemOutput),
  })
  .strict();

export const adminRoleOutput = z
  .object({
    id,
    slug: z.string(),
    name: z.string(),
    description: z.string(),
    is_system: z.boolean(),
    permissions: z.array(adminPermissionInput),
    assigned_user_count: z.number().int().nonnegative(),
    version,
    created_at: instant,
    updated_at: instant,
  })
  .strict();

export const adminRolesListOutput = z
  .object({
    items: z.array(adminRoleOutput),
  })
  .strict();
