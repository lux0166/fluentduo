import { createContext, useContext } from 'react';

export interface DraftState {
  dirty: boolean;
  pending: boolean;
}
export interface UnsavedChanges {
  update: (id: string, state: DraftState | null) => void;
  confirm: (
    action: () => void,
    container?: HTMLElement | null,
    options?: { excludeId?: string; retainDrafts?: boolean },
  ) => void;
}
export const UnsavedContext = createContext<UnsavedChanges | null>(null);
export function useConfirmDiscard() {
  const context = useContext(UnsavedContext);
  return context?.confirm ?? ((action: () => void) => action());
}
