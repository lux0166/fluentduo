import { useSyncExternalStore } from 'react';

export type AdminTheme = 'light' | 'dark';

const storageKey = 'fluentduo:admin-theme';
const listeners = new Set<() => void>();

const parseTheme = (value: string | null): AdminTheme => (value === 'dark' ? 'dark' : 'light');

function readInitialTheme(): AdminTheme {
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // Fallback to system preference / light when storage is unavailable.
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

let currentTheme: AdminTheme = readInitialTheme();

export function getAdminTheme(): AdminTheme {
  return currentTheme;
}

export function applyAdminThemeToDocument(theme: AdminTheme | null) {
  if (theme) {
    document.documentElement.dataset.adminTheme = theme;
  } else {
    delete document.documentElement.dataset.adminTheme;
  }
}

function notify() {
  listeners.forEach((listener) => listener());
}

function storedTheme(event: StorageEvent) {
  if (event.key !== storageKey && event.key !== null) return;
  if (event.storageArea === sessionStorage) return;
  currentTheme = parseTheme(event.newValue);
  notify();
}

export function subscribeAdminTheme(listener: () => void) {
  if (listeners.size === 0) {
    currentTheme = readInitialTheme();
    window.addEventListener('storage', storedTheme);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener('storage', storedTheme);
    }
  };
}

export function setAdminTheme(theme: AdminTheme) {
  currentTheme = theme;
  try {
    localStorage.setItem(storageKey, theme);
  } catch {
    // Do not block theme toggling if storage is unavailable.
  }
  applyAdminThemeToDocument(theme);
  notify();
}

export function toggleAdminTheme(): AdminTheme {
  const next: AdminTheme = currentTheme === 'dark' ? 'light' : 'dark';
  setAdminTheme(next);
  return next;
}

export function useAdminTheme() {
  const theme = useSyncExternalStore(subscribeAdminTheme, getAdminTheme);
  return { theme, setTheme: setAdminTheme, toggleTheme: toggleAdminTheme };
}
