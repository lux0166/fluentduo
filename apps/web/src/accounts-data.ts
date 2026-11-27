import { ApiError, listPath, request, timeoutSignal } from './api';
import type { Output, User } from './api';
export type Account = Output<'/api/v1/users'>['items'][number];
export type AccountsProps = {
  actor: User;
  ownUpdated: (row: User) => void;
  revoked: (reason: 'blocked' | 'password') => void;
};
export const accountStates = { active: 'Đang hoạt động', blocked: 'Đã khóa' } as const;
const MAX_ACCOUNT_SCAN_PAGES = 20;

async function findAccount(predicate: (row: Account) => boolean, signal: AbortSignal) {
  let cursor: string | undefined;
  const seenCursors = new Set<string>();
  for (let pageIndex = 0; pageIndex < MAX_ACCOUNT_SCAN_PAGES; pageIndex += 1) {
    const page: Output<'/api/v1/users'> = await request(
      listPath('/users', { limit: '100', ...(cursor && { cursor }) }),
      { signal },
    );
    const row = page.items.find(predicate);
    if (row) return row;
    const nextCursor = page.next_cursor ?? undefined;
    if (!nextCursor || seenCursors.has(nextCursor)) break;
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }
  return undefined;
}
export async function readAccount(id: string, signal: AbortSignal) {
  const row = await findAccount((row) => row.id === id, signal);
  if (!row) throw new ApiError('NOT_FOUND', 404);
  return row;
}
export async function accountByEmail(email: string) {
  return findAccount((row) => row.email === email, timeoutSignal());
}
