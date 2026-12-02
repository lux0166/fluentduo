import type { Request } from 'express';
import { AppError } from '../errors/app-error';
import type { AdminPermission } from './permissions';

export type Role = 'admin' | 'teacher' | 'student';
export interface Actor {
  id: string;
  roles: Role[];
  permissions: readonly AdminPermission[];
  display_name: string;
  email: string;
  must_change_password: boolean;
  mfa_verified?: boolean;
  mfa_enabled?: boolean;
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
export function hasPermission(actor: Actor, permission: AdminPermission): boolean {
  return actor.permissions.includes(permission);
}
export function hasAnyPermission(actor: Actor, ...permissions: AdminPermission[]): boolean {
  return permissions.some((permission) => actor.permissions.includes(permission));
}
export function isAdminWithPermission(actor: Actor, permission: AdminPermission): boolean {
  return isAdmin(actor) && hasPermission(actor, permission);
}
export function isAdminWithAnyPermission(actor: Actor, ...permissions: AdminPermission[]): boolean {
  return isAdmin(actor) && hasAnyPermission(actor, ...permissions);
}
export function requirePermission(actor: Actor, permission: AdminPermission): void {
  if (!isAdminWithPermission(actor, permission)) throw new AppError(403, 'FORBIDDEN');
}
export function requireAnyPermission(actor: Actor, ...permissions: AdminPermission[]): void {
  if (!isAdminWithAnyPermission(actor, ...permissions)) throw new AppError(403, 'FORBIDDEN');
}
export function isPermissionSubset(
  subset: readonly AdminPermission[],
  superset: readonly AdminPermission[],
): boolean {
  const allowed = new Set<AdminPermission>(superset);
  return subset.every((permission) => allowed.has(permission));
}
