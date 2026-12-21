import { lazy } from 'react';
import type { ReactNode } from 'react';
import type { Role } from './api';
import { LearnerShell } from './components/shell/learner-shell';
import { useUnreadNotificationsCount } from './components/shell/notification-bell-link';
import { StaffSidebarShell } from './components/shell/staff-sidebar-shell';
import { Brand } from './ui';
import './pce/pce.css';

const LazyTeacherShell = lazy(() =>
  Promise.all([import('./teacher-shell'), import('./teacher-workspace.css')]).then(([module]) => ({
    default: module.TeacherShell,
  })),
);

function TeacherShellBridge({
  userId,
  name,
  unreadCount: overrideCount,
  account,
  children,
}: {
  userId: string;
  name: string;
  unreadCount?: number | undefined;
  account: ReactNode;
  children: ReactNode;
}) {
  const unreadCount = useUnreadNotificationsCount(userId || undefined, overrideCount);
  return (
    <LazyTeacherShell userId={userId} name={name} unreadCount={unreadCount} account={account}>
      {children}
    </LazyTeacherShell>
  );
}

export function Shell({
  role,
  name,
  userId,
  unreadCount,
  account,
  children,
}: {
  role: Role;
  name: string;
  userId?: string | undefined;
  unreadCount?: number | undefined;
  account: ReactNode;
  children: ReactNode;
}) {
  if (role === 'student') {
    return (
      <LearnerShell
        name={name}
        userId={userId}
        unreadCount={unreadCount}
        account={account}
        brandFull={<Brand />}
        brandFullDark={<Brand dark />}
        brandCompact={<Brand compact />}
      >
        {children}
      </LearnerShell>
    );
  }
  if (role === 'teacher') {
    return (
      <TeacherShellBridge
        userId={userId ?? ''}
        name={name}
        unreadCount={unreadCount}
        account={account}
      >
        {children}
      </TeacherShellBridge>
    );
  }
  return (
    <StaffSidebarShell
      role={role}
      name={name}
      userId={userId}
      unreadCount={unreadCount}
      account={account}
      brandFull={<Brand />}
      brandCompact={<Brand compact />}
    >
      {children}
    </StaffSidebarShell>
  );
}

export default Shell;
