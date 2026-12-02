import * as React from 'react';
import { cn } from '@/lib/utils';

/** Native `<select>` styled identically to shadcn `Input` for Admin forms and toolbars. */
function AdminSelect({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <select
      data-slot="select"
      className={cn(
        'min-h-9 w-full min-w-0 truncate rounded-md border border-input bg-card py-1.5 pr-8 pl-3 text-sm leading-5 text-foreground shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:bg-input/30 dark:aria-invalid:ring-destructive/40',
        className,
      )}
      {...props}
    />
  );
}

export { AdminSelect };
