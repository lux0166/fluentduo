import { z } from 'zod';
import { emailInput, id, newPassword, pageInput, text, version } from '../../../bootstrap/input';

const role = z.enum(['admin', 'teacher', 'student']);
export const loginInput = z
  .object({ email: emailInput, password: z.string().min(1).max(128) })
  .strict();
export const passwordChangeInput = z
  .object({ old_password: z.string().min(1).max(128), new_password: newPassword })
  .strict();
export const passwordResetRequestInput = z.object({ email: emailInput }).strict();
export const passwordResetConfirmInput = z
  .object({
    token: z.string().trim().min(1).max(256),
    new_password: newPassword,
  })
  .strict();
export const createUserInput = z
  .object({
    email: emailInput,
    display_name: text(120),
    roles: z
      .array(role)
      .min(1)
      .max(3)
      .refine((roles) => new Set(roles).size === roles.length),
    admin_role_ids: z
      .array(id)
      .max(20)
      .refine((ids) => new Set(ids).size === ids.length)
      .optional(),
    temporary_password: newPassword,
  })
  .strict()
  .refine(
    (input) => {
      const hasAdmin = input.roles.includes('admin');
      if (!hasAdmin && input.admin_role_ids !== undefined) return false;
      if (hasAdmin && input.admin_role_ids !== undefined && input.admin_role_ids.length === 0)
        return false;
      return true;
    },
    { path: ['admin_role_ids'] },
  );
export const patchUserInput = z
  .object({
    status: z.enum(['active', 'blocked']).optional(),
    display_name: text(120).optional(),
    version,
  })
  .strict()
  .refine((input) => input.status !== undefined || input.display_name !== undefined);
export const updateUserRolesInput = z
  .object({
    version,
    roles: z
      .array(role)
      .min(1)
      .max(3)
      .refine((roles) => new Set(roles).size === roles.length)
      .optional(),
    admin_role_ids: z
      .array(id)
      .max(20)
      .refine((ids) => new Set(ids).size === ids.length)
      .optional(),
    reason: text(500),
  })
  .strict()
  .refine((input) => input.roles !== undefined || input.admin_role_ids !== undefined)
  .refine(
    (input) => {
      if (
        input.roles !== undefined &&
        !input.roles.includes('admin') &&
        input.admin_role_ids !== undefined
      )
        return false;
      if (input.admin_role_ids !== undefined && input.admin_role_ids.length === 0) return false;
      return true;
    },
    { path: ['admin_role_ids'] },
  );
export const resetPasswordInput = z
  .object({ temporary_password: newPassword, version, reason: text(500) })
  .strict();
export const listUsersInput = pageInput
  .extend({
    role: role.optional(),
    status: z.enum(['active', 'blocked']).optional(),
    q: text(120).optional(),
  })
  .strict();
export const mfaCodeInput = z
  .object({
    code: z.string().trim().min(4).max(32),
  })
  .strict();
export const oauthStartQuery = z
  .object({
    redirect_to: z.string().trim().max(256).optional(),
    intent: z.enum(['login', 'signup']).optional(),
  })
  .strict();
export const oauthCallbackQuery = z.object({
  code: z.string().trim().min(1).max(2048).optional(),
  state: z.string().trim().min(1).max(2048),
  error: z.string().trim().max(128).optional(),
});
