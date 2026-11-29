import { useSyncExternalStore } from 'react';

export type LearnerTheme = 'light' | 'dark';

const storageKey = 'fluentduo:learner-theme';
const listeners = new Set<() => void>();

const parseTheme = (value: string | null): LearnerTheme => (value === 'dark' ? 'dark' : 'light');

let currentTheme: LearnerTheme = 'light';
try {
  currentTheme = parseTheme(localStorage.getItem(storageKey));
} catch {
  // Theme switching still works in memory when storage is unavailable.
}

export function getLearnerTheme(): LearnerTheme {
  return currentTheme;
}

export function applyLearnerThemeToDocument(theme: LearnerTheme | null) {
  if (typeof document === 'undefined') return;
  if (theme) {
    document.documentElement.dataset.learnerTheme = theme;
  } else {
    delete document.documentElement.dataset.learnerTheme;
  }
}

function notify() {
  listeners.forEach((listener) => listener());
}

function handleStorage(event: StorageEvent) {
  if (event.key !== storageKey && event.key !== null) return;
  if (typeof sessionStorage !== 'undefined' && event.storageArea === sessionStorage) return;
  currentTheme = parseTheme(event.newValue);
  applyLearnerThemeToDocument(currentTheme);
  notify();
}

export function subscribeLearnerTheme(listener: () => void) {
  if (listeners.size === 0 && typeof window !== 'undefined') {
    try {
      currentTheme = parseTheme(localStorage.getItem(storageKey));
    } catch {
      // Preserve in-memory preference if browser storage is unavailable.
    }
    window.addEventListener('storage', handleStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
}

export function setLearnerTheme(theme: LearnerTheme) {
  currentTheme = theme;
  try {
    localStorage.setItem(storageKey, theme);
  } catch {
    // Do not block theme toggling if persistence is unavailable.
  }
  applyLearnerThemeToDocument(theme);
  notify();
}

export function toggleLearnerTheme(): LearnerTheme {
  const next: LearnerTheme = currentTheme === 'dark' ? 'light' : 'dark';
  setLearnerTheme(next);
  return next;
}

export function useLearnerTheme() {
  const theme = useSyncExternalStore(subscribeLearnerTheme, getLearnerTheme);
  return { theme, setTheme: setLearnerTheme, toggleTheme: toggleLearnerTheme };
}
