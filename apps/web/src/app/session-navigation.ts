import type { SessionUser } from '@/lib/auth/session-user';
import { liveNavigation } from './live-navigation';

export function sessionHome(user: SessionUser): string {
  if (user.roles.includes('admin')) return '/admin/enrollments';
  return user.roles.includes('teacher') ? '/students' : '/learn';
}

export function loginDestination(user: SessionUser, requested: string | null): string {
  const home = sessionHome(user);
  if (
    !requested?.startsWith('/') ||
    requested.startsWith('//') ||
    /[\\\u0000-\u001f]/u.test(requested)
  )
    return home;
  const target = new URL(requested, window.location.origin);
  if (target.origin !== window.location.origin) return home;
  const navigationTarget = liveNavigation(user).some((item) => item.to === target.pathname);
  const teachingTarget =
    user.roles.some((role) => role === 'admin' || role === 'teacher') &&
    /^\/teach\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(target.pathname);
  return navigationTarget || teachingTarget
    ? `${target.pathname}${target.search}${target.hash}`
    : home;
}
