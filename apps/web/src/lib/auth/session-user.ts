import { record, string, list, boolean } from '@/lib/http/response';
import type { paths } from '@fluentduo/contracts';
type SessionWire = paths['/api/v1/auth/me']['get']['responses'][200]['content']['application/json'];

export interface SessionUser {
  id: SessionWire['id'];
  name: SessionWire['display_name'];
  roles: SessionWire['roles'];
  mustChangePassword: SessionWire['must_change_password'];
}
export function parseUser(input: unknown): SessionUser {
  const row = record(input);
  const roles = list(row['roles']).map((value) => {
    const role = string(value);
    if (role !== 'student' && role !== 'teacher' && role !== 'admin')
      throw new Error('Vai trò phiên không hợp lệ.');
    return role;
  });
  if (!roles.length || roles.some((role) => !['student', 'teacher', 'admin'].includes(role)))
    throw new Error('Vai trò phiên không hợp lệ.');
  return {
    id: string(row['id']),
    name: string(row['display_name']),
    roles,
    mustChangePassword: boolean(row['must_change_password']),
  };
}
