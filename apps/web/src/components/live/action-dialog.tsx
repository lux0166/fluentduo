import { useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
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
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';

export function ActionDialog({
  title,
  description,
  label,
  children,
  action,
  onSuccess,
  draftScope,
  onOpenChange,
}: {
  title: string;
  description: string;
  label?: string;
  children: ReactNode;
  action: (form: FormData, send: Send) => Promise<unknown>;
  onSuccess: () => void;
  draftScope?: RefObject<HTMLElement | null>;
  onOpenChange?: (open: boolean) => void;
}) {
  const content = useRef<HTMLDivElement>(null),
    confirmDiscard = useConfirmDiscard();
  const [open, setOpen] = useState(false),
    [pending, setPending] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!pending) {
          if (value) {
            setOpen(true);
            onOpenChange?.(true);
          } else
            confirmDiscard(() => {
              setOpen(false);
              onOpenChange?.(false);
            }, content.current);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">{label ?? title}</Button>
      </DialogTrigger>
      <DialogContent
        ref={content}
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
          {...(draftScope ? { draftScope } : {})}
          action={action}
          onPendingChange={setPending}
          onSuccess={() => {
            onSuccess();
            setOpen(false);
            onOpenChange?.(false);
          }}
        >
          {children}
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
