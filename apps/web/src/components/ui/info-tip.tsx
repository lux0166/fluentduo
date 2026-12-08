import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconInfoCircle } from '@tabler/icons-react';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

type WorkspaceShell = '' | 'learner' | 'pre-enrollment' | 'teacher' | 'admin';

function readShellAttr(el: HTMLElement | null): WorkspaceShell {
  const attr = el?.closest('[data-workspace-shell]')?.getAttribute('data-workspace-shell');
  return attr === 'learner' || attr === 'pre-enrollment' || attr === 'teacher' || attr === 'admin'
    ? attr
    : '';
}

/**
 * Accessible progressive-disclosure trigger for secondary rules and notes.
 * Keeps screens scannable ("nói ít hiểu nhiều") while remaining keyboard- and touch-accessible (WCAG 2.0 AA).
 */
export function InfoTip({
  label = 'Xem giải thích',
  children,
  className,
  workspaceShell,
}: {
  label?: string;
  children: ReactNode;
  className?: string;
  workspaceShell?: WorkspaceShell;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [detectedShell, setDetectedShell] = useState<WorkspaceShell>('');

  useEffect(() => {
    if (workspaceShell === undefined) {
      setDetectedShell(readShellAttr(triggerRef.current));
    }
  }, [workspaceShell]);

  return (
    <Popover
      onOpenChange={(open) => {
        if (open && workspaceShell === undefined) {
          setDetectedShell(readShellAttr(triggerRef.current));
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={label}
          title={label}
          className={cn(
            '-my-1.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            className,
          )}
        >
          <IconInfoCircle size={17} stroke={1.75} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        workspaceShell={workspaceShell ?? detectedShell}
        align="end"
        className="text-xs leading-relaxed text-foreground"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
