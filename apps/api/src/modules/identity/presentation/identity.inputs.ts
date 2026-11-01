import { z } from 'zod';
import { pageInput, searchText, text, version } from '../../../bootstrap/input';

const email = z
  .email()
  .max(254)
  .transform((value) => value.trim().toLowerCase());
const password = z.string().min(12).max(128);
const role = z.enum(['admin', 'teacher', 'student']);
export const loginInput = z.object({ email, password: z.string().min(1).max(128) }).strict();
export const passwordChangeInput = z
  .object({ old_password: z.string().min(1).max(128), new_password: password })
  .strict();
export const createUserInput = z
  .object({
    email,
    display_name: text(120),
    roles: z
      .array(role)
      .min(1)
      .max(3)
      .refine((roles) => new Set(roles).size === roles.length),
    temporary_password: password,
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
  .object({ temporary_password: password, version, reason: text(500) })
  .strict();
export const listUsersInput = pageInput
  .extend({
    role: role.optional(),
    status: z.enum(['active', 'blocked']).optional(),
    q: searchText.optional(),
  })
  .strict();
