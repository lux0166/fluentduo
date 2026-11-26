import { listPath, request, timeoutSignal } from './api';
import type { Output, User } from './api';
export type Account = Output<'/api/v1/users'>['items'][number];
export type AccountsProps = {
  actor: User;
  ownUpdated: (row: User) => void;
  revoked: (reason: 'blocked' | 'password') => void;
};
export const accountStates = { active: 'Đang hoạt động', blocked: 'Đã khóa' } as const;

export async function readAccount(id: string, signal: AbortSignal) {
  return request<Account>(`/users/${encodeURIComponent(id)}`, { signal });
}

export async function accountByEmail(email: string) {
  const page = await request<Output<'/api/v1/users'>>(
    listPath('/users', { q: email, limit: '20' }),
    { signal: timeoutSignal() },
  );
  return page.items.find((row) => row.email === email);
}
