import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { IconChevronDown, IconDeviceDesktop, IconMoon, IconSun } from '@tabler/icons-react';
import type { Role } from '@/api';
import { roles } from '@/copy';
import { useLearnerTheme, type LearnerThemePreference } from '@/learner-theme';
import { MotionSettings } from '@/motion-settings';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { getUserInitials } from './user-initials';

export function AccountDropdown({
  name,
  role,
  account,
  compact = false,
  metaBreakpoint = 'lg',
  workspaceShell,
}: {
  name: string;
  role: Role;
  account: ReactNode;
  compact?: boolean;
  metaBreakpoint?: 'lg' | 'xl';
  workspaceShell?: '' | 'learner' | 'pre-enrollment' | 'teacher' | 'admin' | undefined;
}) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { preference, setTheme } = useLearnerTheme();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const initial = getUserInitials(name, 'U');
  const themeChoices: ReadonlyArray<{
    value: LearnerThemePreference;
    label: string;
    Icon: typeof IconSun;
  }> = [
    { value: 'light', label: 'Sáng', Icon: IconSun },
    { value: 'dark', label: 'Tối', Icon: IconMoon },
    { value: 'system', label: 'Hệ thống', Icon: IconDeviceDesktop },
  ];

  return (
    <div className="account">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              'account-trigger inline-flex min-h-11 max-w-full items-center gap-2 rounded-full bg-transparent py-1 pr-1 pl-1 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              !compact && (metaBreakpoint === 'xl' ? 'xl:pr-2.5' : 'lg:pr-2.5'),
            )}
            aria-label={'Tài khoản ' + name}
            aria-description={roles[role]}
          >
            <Avatar className="account-avatar size-9 border-0" aria-hidden="true">
              <AvatarFallback
                className={role === 'student' ? 'bg-learner-accent-soft text-primary' : undefined}
              >
                {initial}
              </AvatarFallback>
            </Avatar>
            {!compact && (
              <span
                className={cn(
                  'account-meta hidden min-w-0 flex-col leading-tight',
                  metaBreakpoint === 'xl' ? 'xl:flex' : 'lg:flex',
                )}
              >
                <strong className="max-w-36 truncate text-xs font-semibold text-foreground">
                  {name}
                </strong>
              </span>
            )}
            {!compact && (
              <IconChevronDown
                size={15}
                stroke={1.75}
                aria-hidden="true"
                className={cn(
                  'hidden shrink-0 text-muted-foreground',
                  metaBreakpoint === 'xl' ? 'xl:block' : 'lg:block',
                )}
              />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          workspaceShell={workspaceShell ?? (role === 'student' ? 'learner' : role)}
          align="end"
          sideOffset={8}
          className="account-menu w-72 max-w-[90vw] p-2"
          onClick={(event) => {
            const target = event.target;
            if (target instanceof Element && target.closest('a, button[data-close-menu="true"]')) {
              setOpen(false);
            }
          }}
        >
          <div className="px-2.5 py-2">
            <p className="account-title truncate text-sm font-semibold text-foreground">{name}</p>
            <p className="text-xs text-muted-foreground">{roles[role]}</p>
          </div>
          <Separator className="my-1.5" />
          <div className="flex flex-col gap-1">{account}</div>
          {role === 'student' && (
            <>
              <Separator className="my-2" />
              <div className="px-1.5" data-testid="account-theme-selector">
                <p className="mb-1.5 text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">
                  Giao diện hiển thị
                </p>
                <div
                  className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/60 p-1"
                  role="group"
                  aria-label="Chế độ giao diện học viên"
                >
                  {themeChoices.map(({ value, label, Icon }) => {
                    const selected = preference === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        data-testid={`learner-theme-mode-${value}`}
                        onClick={() => setTheme(value)}
                        className={cn(
                          'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                          selected
                            ? 'bg-card text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <Icon size={14} stroke={1.75} aria-hidden="true" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
          <Separator className="my-2" />
          <div className="px-1.5 pb-1">
            <MotionSettings />
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
