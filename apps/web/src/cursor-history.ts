import { useState } from 'react';

const CURSOR_STACK_PREFIX = 'fluentduo:cursor-stack:';
const MAX_STORED_CURSORS = 25;

export function clearAllCursorHistory() {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    const storage = window.sessionStorage;
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(CURSOR_STACK_PREFIX)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // Ignore storage quota or restricted-context failures
  }
}

function readStackMap(storageKey: string): Record<string, string[]> {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const map: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
        map[key] = value;
      }
    }
    return map;
  } catch {
    return {};
  }
}

function writeStackMap(storageKey: string, map: Record<string, string[]>) {
  try {
    const entries = Object.entries(map).slice(-MAX_STORED_CURSORS);
    window.sessionStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota or restricted-context failures
  }
}

export function useCursorHistory(scopeKey: string, cursor: string) {
  const storageKey = CURSOR_STACK_PREFIX + scopeKey;
  const [, setRevision] = useState(0);
  const previous = cursor ? (readStackMap(storageKey)[cursor] ?? []) : [];

  function pushCursor(nextCursor: string) {
    if (!nextCursor) return;
    const map = readStackMap(storageKey);
    delete map[nextCursor];
    map[nextCursor] = [...previous, cursor];
    writeStackMap(storageKey, map);
    setRevision((n) => n + 1);
  }

  function popCursor() {
    const target = previous.at(-1) ?? '';
    const map = readStackMap(storageKey);
    if (target) {
      delete map[target];
      map[target] = previous.slice(0, -1);
    }
    writeStackMap(storageKey, map);
    setRevision((n) => n + 1);
    return target;
  }

  function clearHistory() {
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // Ignore storage quota or restricted-context failures
    }
    setRevision((n) => n + 1);
  }

  return { previous, pushCursor, popCursor, clearHistory };
}

export function usePageCursor() {
  const [stack, setStack] = useState<string[]>([]);
  return {
    cursor: stack.at(-1),
    previous: stack.length ? () => setStack((rows) => rows.slice(0, -1)) : undefined,
    next: (cursor: string) =>
      setStack((rows) => (rows.includes(cursor) ? rows : [...rows, cursor])),
    reset: () => setStack([]),
  };
}
