import type { ComponentProps } from 'react';
import { useFieldMeta } from '@/lib/field-meta';
import { cn } from '@/lib/utils';

export function InputGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="input-group"
      className={cn(
        'flex min-h-11 w-full items-center overflow-hidden rounded-lg border border-input bg-card text-sm text-foreground shadow-2xs transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:focus-within:ring-destructive',
        className,
      )}
      {...props}
    />
  );
}

export function InputGroupInput({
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
      data-slot="input-group-control"
      aria-describedby={ariaDescribedBy ?? meta.describedBy}
      aria-invalid={ariaInvalid ?? (meta.invalid || undefined)}
      className={cn(
        'min-h-11 w-full min-w-0 flex-1 rounded-none border-0 bg-transparent px-3 py-2 text-sm text-foreground shadow-none tabular-nums placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function InputGroupAddon({
  className,
  align = 'inline-end',
  ...props
}: ComponentProps<'div'> & { align?: 'inline-start' | 'inline-end' }) {
  return (
    <div
      data-slot="input-group-addon"
      data-align={align}
      className={cn(
        'flex shrink-0 items-center self-stretch px-3 text-xs font-medium text-muted-foreground select-none',
        align === 'inline-start' ? 'border-r border-border/70' : 'border-l border-border/70',
        className,
      )}
      {...props}
    />
  );
}

export function InputGroupText({ className, ...props }: ComponentProps<'span'>) {
  return <span className={cn('text-xs font-medium text-muted-foreground', className)} {...props} />;
}
