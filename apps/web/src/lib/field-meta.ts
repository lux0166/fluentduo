import { createContext, useContext } from 'react';

export type FieldMeta = { describedBy?: string | undefined; invalid?: boolean | undefined };

export const FieldMetaContext = createContext<FieldMeta>({});

export function useFieldMeta() {
  return useContext(FieldMetaContext);
}
