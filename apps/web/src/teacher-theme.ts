import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

export type TeacherTheme = 'light' | 'dark';

const storageKey = 'fluentduo:teacher-theme';
const listeners = new Set<() => void>();

const parseTheme = (value: string | null): TeacherTheme => (value === 'dark' ? 'dark' : 'light');

let currentTheme: TeacherTheme = 'light';
try {
  currentTheme = parseTheme(localStorage.getItem(storageKey));
} catch {
  // Theme switching still works in memory when storage is unavailable.
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

export function getTeacherTheme(): TeacherTheme {
  return currentTheme;
}

export function applyTeacherThemeToDocument(theme: TeacherTheme | null) {
  if (theme) {
    document.documentElement.dataset.teacherTheme = theme;
  } else {
    delete document.documentElement.dataset.teacherTheme;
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

export function subscribeTeacherTheme(listener: () => void) {
  if (listeners.size === 0) {
    try {
      currentTheme = parseTheme(localStorage.getItem(storageKey));
    } catch {
      // Preserve in-memory preference if browser storage is unavailable.
    }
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

export function setTeacherTheme(theme: TeacherTheme) {
  currentTheme = theme;
  try {
    localStorage.setItem(storageKey, theme);
  } catch {
    // Do not block theme toggling if persistence is unavailable.
  }
  applyTeacherThemeToDocument(theme);
  notify();
}

export function toggleTeacherTheme(): TeacherTheme {
  const next: TeacherTheme = currentTheme === 'dark' ? 'light' : 'dark';
  setTeacherTheme(next);
  return next;
}

export function toggleTeacherThemeWithRipple(
  originElement: HTMLElement | null,
  reducedMotion: boolean,
) {
  const next: TeacherTheme = currentTheme === 'dark' ? 'light' : 'dark';
  const doc = document as DocumentWithViewTransition;

  if (reducedMotion || !doc.startViewTransition || !originElement) {
    setTeacherTheme(next);
    return;
  }

  const rect = originElement.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const maxRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const root = document.documentElement;
  root.classList.add('teacher-theme-transitioning');

  try {
    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        setTeacherTheme(next);
      });
    });

    transition.ready
      .then(() => {
        root.animate(
          {
            clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${maxRadius}px at ${x}px ${y}px)`],
          },
          {
            duration: 540,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => undefined);

    transition.finished
      .catch(() => undefined)
      .finally(() => {
        root.classList.remove('teacher-theme-transitioning');
      });
  } catch {
    root.classList.remove('teacher-theme-transitioning');
    setTeacherTheme(next);
  }
}

export function useTeacherTheme() {
  const theme = useSyncExternalStore(subscribeTeacherTheme, getTeacherTheme);
  return { theme, setTheme: setTeacherTheme, toggleTheme: toggleTeacherTheme };
}
