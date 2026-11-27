import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Card({ className, role, ...props }: ComponentProps<'div'>) {
  const inferredRole =
    role ?? (props['aria-label'] || props['aria-labelledby'] ? 'region' : undefined);
  return (
    <div
      data-slot="card"
      role={inferredRole}
      className={cn(
        'flex min-w-0 flex-col rounded-xl border border-border bg-card text-card-foreground shadow-[0_2px_10px_-2px_rgb(28_25_23_/_0.06),0_1px_3px_rgb(28_25_23_/_0.04)]',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn('flex flex-wrap items-start justify-between gap-2 px-5 pt-5 pb-3', className)}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: ComponentProps<'h2'>) {
  return (
    <h2
      data-slot="card-title"
      className={cn(
        'text-base font-semibold leading-snug tracking-tight text-foreground',
        className,
      )}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return (
    <p
      data-slot="card-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export function CardAction({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-action"
      className={cn('flex min-w-0 max-w-full flex-wrap items-center gap-2', className)}
      {...props}
    />
  );
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('px-5 pb-5', className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        'flex flex-wrap items-center gap-2 border-t border-border px-5 py-3.5',
        className,
      )}
      {...props}
    />
  );
}
