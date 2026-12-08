import type { ComponentProps } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from '@/lib/utils';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

export function PopoverContent({
  className,
  align = 'center',
  sideOffset = 6,
  workspaceShell = '',
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content> & {
  workspaceShell?: '' | 'learner' | 'pre-enrollment' | 'teacher' | 'admin';
}) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        data-workspace-shell={workspaceShell}
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'z-50 w-72 max-w-[90vw] rounded-xl border border-border bg-popover p-3.5 text-sm text-popover-foreground shadow-lg focus:outline-none',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
