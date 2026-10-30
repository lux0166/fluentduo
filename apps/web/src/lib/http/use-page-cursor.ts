import { useState } from 'react';

export function usePageCursor() {
  const [cursor, setCursor] = useState<string | null>(null);
  const [previous, setPrevious] = useState<(string | null)[]>([]);
  return {
    query: cursor ? `&cursor=${encodeURIComponent(cursor)}` : '',
    hasPrevious: previous.length > 0,
    reset() {
      setCursor(null);
      setPrevious([]);
    },
    next(value: string) {
      setPrevious((items) => [...items, cursor]);
      setCursor(value);
    },
    back() {
      setCursor(previous.at(-1) ?? null);
      setPrevious((items) => items.slice(0, -1));
    },
  };
}
