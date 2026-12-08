import type { ComponentProps } from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { IconCheck } from '@tabler/icons-react';
import { cn } from '@/lib/utils';

export function Checkbox({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <span
      className={cn('relative inline-flex size-4 shrink-0 items-center justify-center', className)}
    >
      <CheckboxPrimitive.Root
        data-slot="checkbox"
        className="group/checkbox peer inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md bg-transparent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        {...props}
      >
        <span className="inline-flex size-4 items-center justify-center rounded-[4px] border border-muted-foreground/45 bg-card text-primary-foreground shadow-2xs transition-colors group-focus-visible/checkbox:ring-2 group-focus-visible/checkbox:ring-ring group-focus-visible/checkbox:ring-offset-2 group-focus-visible/checkbox:ring-offset-background group-data-[state=checked]/checkbox:border-primary group-data-[state=checked]/checkbox:bg-primary group-data-[state=checked]/checkbox:text-primary-foreground">
          <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
            <IconCheck size={12} stroke={2.5} aria-hidden="true" />
          </CheckboxPrimitive.Indicator>
        </span>
      </CheckboxPrimitive.Root>
    </span>
  );
}
