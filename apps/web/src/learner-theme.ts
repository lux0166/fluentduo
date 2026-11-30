import { useSyncExternalStore } from 'react';

export type LearnerThemePreference = 'light' | 'dark' | 'system';
export type ResolvedLearnerTheme = 'light' | 'dark';
export type LearnerTheme = ResolvedLearnerTheme;

const storageKey = 'fluentduo:learner-theme';
const listeners = new Set<() => void>();

const parsePreference = (value: string | null): LearnerThemePreference => {
  if (value === 'dark') return 'dark';
  if (value === 'system') return 'system';
  return 'light';
};

let currentPreference: LearnerThemePreference = 'light';
try {
  currentPreference = parsePreference(localStorage.getItem(storageKey));
} catch {
  // Theme switching still works in memory when storage is unavailable.
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function resolveLearnerTheme(
  preference: LearnerThemePreference,
  prefersDark: boolean,
): ResolvedLearnerTheme {
  if (preference === 'system') {
    return prefersDark ? 'dark' : 'light';
  }
  return preference === 'dark' ? 'dark' : 'light';
}

export function getLearnerThemePreference(): LearnerThemePreference {
  return currentPreference;
}

export function getLearnerTheme(): ResolvedLearnerTheme {
  return resolveLearnerTheme(currentPreference, getSystemPrefersDark());
}

export function applyLearnerThemeToDocument(theme: ResolvedLearnerTheme | null) {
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
  currentPreference = parsePreference(event.newValue);
  applyLearnerThemeToDocument(getLearnerTheme());
  notify();
}

function handleMediaChange() {
  if (currentPreference !== 'system') return;
  applyLearnerThemeToDocument(getLearnerTheme());
  notify();
}

let mediaQueryList: MediaQueryList | null = null;

export function subscribeLearnerTheme(listener: () => void) {
  if (listeners.size === 0 && typeof window !== 'undefined') {
    try {
      currentPreference = parsePreference(localStorage.getItem(storageKey));
    } catch {
      // Preserve in-memory preference if browser storage is unavailable.
    }
    window.addEventListener?.('storage', handleStorage);
    if (typeof window.matchMedia === 'function') {
      try {
        mediaQueryList = window.matchMedia('(prefers-color-scheme: dark)');
        mediaQueryList.addEventListener?.('change', handleMediaChange);
      } catch {
        mediaQueryList = null;
      }
    }
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener?.('storage', handleStorage);
      mediaQueryList?.removeEventListener?.('change', handleMediaChange);
      mediaQueryList = null;
    }
  };
}

export function setLearnerTheme(preference: LearnerThemePreference) {
  currentPreference = preference;
  try {
    localStorage.setItem(storageKey, preference);
  } catch {
    // Do not block theme toggling if persistence is unavailable.
  }
  applyLearnerThemeToDocument(getLearnerTheme());
  notify();
}

export function toggleLearnerTheme(): ResolvedLearnerTheme {
  const next: ResolvedLearnerTheme = getLearnerTheme() === 'dark' ? 'light' : 'dark';
  setLearnerTheme(next);
  return next;
}

export function useLearnerTheme() {
  const preference = useSyncExternalStore(subscribeLearnerTheme, getLearnerThemePreference);
  const theme = useSyncExternalStore(subscribeLearnerTheme, getLearnerTheme);
  return { preference, theme, setTheme: setLearnerTheme, toggleTheme: toggleLearnerTheme };
}
