import type { Request } from 'express';
import { AppError } from '../errors/app-error';

export type Role = 'admin' | 'teacher' | 'student';
export interface Actor {
  id: string;
  roles: Role[];
  display_name: string;
  email: string;
  must_change_password: boolean;
  session_id: string;
  csrf_token_hash: string;
  csrf_nonce?: string | null;
}
export interface AuthRequest extends Request {
  actor?: Actor;
}
export function actorFrom(request: AuthRequest): Actor {
  if (!request.actor) throw new AppError(401, 'UNAUTHENTICATED');
  return request.actor;
}
export function requireRole(actor: Actor, ...roles: Role[]): void {
  if (!roles.some((role) => actor.roles.includes(role))) throw new AppError(403, 'FORBIDDEN');
}
export function isAdmin(actor: Actor): boolean {
  return actor.roles.includes('admin');
}
