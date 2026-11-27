import { useSyncExternalStore } from 'react';

export type MotionPreference = 'system' | 'on' | 'off';
const storageKey = 'fluentduo:motion';
const device: Pick<MediaQueryList, 'matches' | 'addEventListener' | 'removeEventListener'> =
  typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : {
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      };
const listeners = new Set<() => void>();
let keyboardInteraction = false;
let initialized = false;
let mediaBound = false;
const parse = (value: string | null): MotionPreference =>
  value === 'on' || value === 'off' ? value : 'system';
let preference: MotionPreference = 'system';
try {
  preference = parse(localStorage.getItem(storageKey));
} catch {
  // The setting still works in memory when browser storage is unavailable.
}

export function isMotionReduced() {
  return preference === 'off' || (preference === 'system' && device.matches);
}

export function applyMotionPreference() {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.motion = isMotionReduced() ? 'reduced' : 'full';
  }
}

export function isKeyboardInteraction() {
  return keyboardInteraction;
}

function bindGlobalMotionListeners() {
  if (mediaBound) return;
  mediaBound = true;
  device.addEventListener('change', notify);
  window.addEventListener('storage', storedChoice);
}

// Installed once for the document lifetime, before React mounts. Restoring focus
// after a pointer-opened dialog does not reliably update :focus-visible on Enter.
export function initializeMotion() {
  if (initialized) {
    applyMotionPreference();
    return;
  }
  initialized = true;
  applyMotionPreference();
  bindGlobalMotionListeners();
  document.addEventListener(
    'keydown',
    (event) => {
      if (!event.altKey && !event.ctrlKey && !event.metaKey) keyboardInteraction = true;
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    () => {
      keyboardInteraction = false;
    },
    true,
  );
}

function notify() {
  applyMotionPreference();
  listeners.forEach((listener) => listener());
}

function storedChoice(event: StorageEvent) {
  if (event.key !== storageKey && event.key !== null) return;
  // Session storage is independent from this browser-wide preference.
  if (event.storageArea === sessionStorage) return;
  preference = parse(event.newValue);
  notify();
}

export function subscribeMotion(listener: () => void) {
  bindGlobalMotionListeners();
  applyMotionPreference();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot() {
  return `${preference}:${isMotionReduced()}`;
}

export function setMotionPreference(value: MotionPreference) {
  preference = value;
  try {
    localStorage.setItem(storageKey, value);
  } catch {
    // Do not block the setting if persistence is unavailable.
  }
  notify();
}

export function useMotion() {
  useSyncExternalStore(subscribeMotion, snapshot);
  return { preference, reduced: isMotionReduced(), setPreference: setMotionPreference };
}
