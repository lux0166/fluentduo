import type { ComponentProps } from 'react';
import { IconChevronDown } from '@tabler/icons-react';
import { useFieldMeta } from '@/lib/field-meta';
import { cn } from '@/lib/utils';

export function NativeSelect({
  className,
  children,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...props
}: ComponentProps<'select'>) {
  const meta = useFieldMeta();
  return (
    <div className="relative w-full min-w-0" data-slot="native-select-wrapper">
      <select
        data-slot="native-select"
        aria-describedby={ariaDescribedBy ?? meta.describedBy}
        aria-invalid={ariaInvalid ?? (meta.invalid || undefined)}
        className={cn(
          'flex h-11 w-full min-w-0 appearance-none truncate rounded-lg border border-input bg-card py-2 pr-9 pl-3 text-sm text-foreground shadow-2xs transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <IconChevronDown
        size={16}
        stroke={1.75}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}
