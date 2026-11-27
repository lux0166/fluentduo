import type { ComponentProps } from 'react';
import { useFieldMeta } from '@/lib/field-meta';
import { cn } from '@/lib/utils';

export function Input({
  className,
  type,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...props
}: ComponentProps<'input'>) {
  const meta = useFieldMeta();
  return (
    <input
      type={type}
      data-slot="input"
      aria-describedby={ariaDescribedBy ?? meta.describedBy}
      aria-invalid={ariaInvalid ?? (meta.invalid || undefined)}
      className={cn(
        'flex h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground shadow-2xs transition-colors placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive',
        className,
      )}
      {...props}
    />
  );
}
