import { useCallback, useRef } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function ReviewUnsavedChanges({ dirty }: { dirty: boolean }) {
  const stayButton = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement>(null);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );
  useBeforeUnload(
    useCallback(
      (event) => {
        if (dirty) {
          event.preventDefault();
          event.returnValue = '';
        }
      },
      [dirty],
    ),
  );

  return (
    <Dialog
      open={blocker.state === 'blocked'}
      onOpenChange={(open) => {
        if (!open && blocker.state === 'blocked') blocker.reset();
      }}
    >
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (document.activeElement instanceof HTMLElement)
            previousFocus.current = document.activeElement;
          stayButton.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (previousFocus.current?.isConnected) previousFocus.current.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Rời bài đang viết?</DialogTitle>
          <DialogDescription>Nội dung chưa được lưu sẽ bị mất.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              if (blocker.state === 'blocked') blocker.proceed();
            }}
          >
            Rời trang
          </Button>
          <Button
            ref={stayButton}
            onClick={() => {
              if (blocker.state === 'blocked') blocker.reset();
            }}
          >
            Ở lại
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
