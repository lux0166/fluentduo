import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ActionForm } from './action-form';
import type { Send } from './action-form';

export function ActionDialog({
  title,
  description,
  label,
  children,
  action,
  onSuccess,
}: {
  title: string;
  description: string;
  label?: string;
  children: ReactNode;
  action: (form: FormData, send: Send) => Promise<unknown>;
  onSuccess: () => void;
}) {
  const [open, setOpen] = useState(false),
    [pending, setPending] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!pending) setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">{label ?? title}</Button>
      </DialogTrigger>
      <DialogContent
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <ActionForm
          label={title}
          action={action}
          onPendingChange={setPending}
          onSuccess={() => {
            onSuccess();
            setOpen(false);
          }}
        >
          {children}
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
