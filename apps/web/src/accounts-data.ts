import { ApiError, collectPages, timeoutSignal } from './api';
import type { Output, User } from './api';
export type Account = Output<'/api/v1/users'>['items'][number];
export type AccountsProps = {
  actor: User;
  ownUpdated: (row: User) => void;
  revoked: (reason: 'blocked' | 'password') => void;
};
export const accountStates = { active: 'Đang hoạt động', blocked: 'Đã khóa' } as const;
export async function readAccount(id: string, signal: AbortSignal) {
  const rows = await collectPages<Account>('/users', {}, signal);
  const row = rows.find((row) => row.id === id);
  if (!row) throw new ApiError('NOT_FOUND', 404);
  return row;
}
export async function accountByEmail(email: string) {
  return (await collectPages<Account>('/users', {}, timeoutSignal())).find(
    (row) => row.email === email,
  );
}
