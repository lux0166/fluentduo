import { createContext, useContext } from 'react';
import type { SessionUser } from './session-user';

export interface AuthenticatedSession {
  user: SessionUser;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}
export const SessionContext = createContext<AuthenticatedSession | null>(null);
export function useSession(): AuthenticatedSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Không có phiên đăng nhập.');
  return session;
}
