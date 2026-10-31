import { useEffect, useRef } from 'react';

// Adding/removing rows must reach the same unsaved-form guard as editing a native field.
export function useStructureInput(value: string) {
  const input = useRef<HTMLInputElement>(null);
  const previous = useRef(value);
  useEffect(() => {
    if (previous.current !== value)
      input.current?.dispatchEvent(new Event('input', { bubbles: true }));
    previous.current = value;
  }, [value]);
  return input;
}
