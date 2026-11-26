import { z } from 'zod';
import { emailInput, newPassword, pageInput, text, version } from '../../../bootstrap/input';

const role = z.enum(['admin', 'teacher', 'student']);
export const loginInput = z
  .object({ email: emailInput, password: z.string().min(1).max(128) })
  .strict();
export const passwordChangeInput = z
  .object({ old_password: z.string().min(1).max(128), new_password: newPassword })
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
    temporary_password: newPassword,
  })
  .strict();
export const patchUserInput = z
  .object({
    status: z.enum(['active', 'blocked']).optional(),
    display_name: text(120).optional(),
    version,
  })
  .strict()
  .refine((input) => input.status !== undefined || input.display_name !== undefined);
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
