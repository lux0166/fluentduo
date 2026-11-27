import type { ReactNode } from 'react';
import type { Role } from './api';
import { LearnerShell } from './components/shell/learner-shell';
import { StaffSidebarShell } from './components/shell/staff-sidebar-shell';
import { Brand } from './ui';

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
        brandCompact={<Brand compact />}
      >
        {children}
      </LearnerShell>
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
