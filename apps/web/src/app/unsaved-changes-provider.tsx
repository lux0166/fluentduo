import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useBlocker } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { UnsavedContext } from '@/lib/forms/unsaved-context';
import type { DraftState } from '@/lib/forms/unsaved-context';

export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const drafts = useRef(new Map<string, DraftState>());
  const [states, setStates] = useState<DraftState[]>([]);
  const [intent, setIntent] = useState<{
    action: () => void;
    ids: string[];
    retainDrafts?: boolean;
  } | null>(null);
  const update = useCallback((id: string, state: DraftState | null) => {
    const previous = drafts.current.get(id);
    if (state && previous?.dirty === state.dirty && previous.pending === state.pending) return;
    if (state) drafts.current.set(id, state);
    else if (!drafts.current.delete(id)) return;
    setStates([...drafts.current.values()]);
  }, []);
  const hasChanges = states.some((state) => state.dirty || state.pending);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      [...drafts.current.values()].some((state) => state.dirty || state.pending) &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );
  const confirm = useCallback(
    (
      action: () => void,
      container?: HTMLElement | null,
      options?: { excludeId?: string; retainDrafts?: boolean },
    ) => {
      const ids = (
        container
          ? [...container.querySelectorAll<HTMLElement>('[data-unsaved-id]')]
              .map((form) => form.dataset['unsavedId'])
              .filter((id): id is string => Boolean(id))
          : [...drafts.current.keys()]
      ).filter((id) => id !== options?.excludeId);
      if (
        ids.some((id) => {
          const state = drafts.current.get(id);
          return state?.dirty || state?.pending;
        })
      )
        setIntent({ action, ids, ...(options?.retainDrafts ? { retainDrafts: true } : {}) });
      else action();
    },
    [],
  );
  useEffect(() => {
    if (!hasChanges) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [hasChanges]);
  const context = useMemo(() => ({ update, confirm }), [update, confirm]);
  const blocked = blocker.state === 'blocked';
  const pending = intent
    ? intent.ids.some((id) => drafts.current.get(id)?.pending)
    : states.some((state) => state.pending);
  const stay = () => {
    setIntent(null);
    if (blocker.state === 'blocked') blocker.reset();
  };
  const leave = () => {
    if (pending) return;
    if (intent) {
      if (!intent.retainDrafts) for (const id of intent.ids) drafts.current.delete(id);
      setStates([...drafts.current.values()]);
      setIntent(null);
      intent.action();
    } else if (blocker.state === 'blocked') {
      drafts.current.clear();
      setStates([]);
      blocker.proceed();
    }
  };
  useEffect(() => {
    if (
      intent &&
      !intent.ids.some((id) => {
        const state = drafts.current.get(id);
        return state?.dirty || state?.pending;
      })
    ) {
      setIntent(null);
      intent.action();
    } else if (!intent && blocker.state === 'blocked' && !hasChanges) blocker.proceed();
  }, [intent, blocker, hasChanges]);
  return (
    <UnsavedContext value={context}>
      {children}
      <Dialog
        open={Boolean(intent) || blocked}
        onOpenChange={(open) => {
          if (!open) stay();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{pending ? 'Đang lưu thay đổi' : 'Bạn có nội dung chưa lưu'}</DialogTitle>
            <DialogDescription>
              {pending
                ? 'Chờ thao tác hoàn tất trước khi rời màn hình.'
                : 'Rời đi sẽ bỏ những thay đổi chưa lưu.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={stay}>
              Ở lại
            </Button>
            {!pending && <Button onClick={leave}>{intent ? 'Bỏ thay đổi' : 'Rời trang'}</Button>}
          </div>
        </DialogContent>
      </Dialog>
    </UnsavedContext>
  );
}
