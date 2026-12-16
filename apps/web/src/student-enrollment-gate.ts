import { useEffect, useSyncExternalStore } from 'react';
import {
  isSessionLogoutInProgress,
  registerSessionCacheClearer,
  request,
  type Output,
} from './api';

export const studentPreEnrollmentPath = '/student/de-xuat';
export const studentPreEnrollmentRoadmapPath = studentPreEnrollmentPath + '/lo-trinh';
export const studentPreEnrollmentCatalogPath = studentPreEnrollmentPath + '/khoa-hoc';
export const studentPreEnrollmentTeacherBasePath = studentPreEnrollmentPath + '/giao-vien';

export function studentPreEnrollmentTeacherPath(teacherId: string): string {
  return studentPreEnrollmentTeacherBasePath + '/' + encodeURIComponent(teacherId);
}

function normalizePath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.replace(/\/+$/, '');
  }
  return pathname;
}

function normalizeSearch(search?: string): string {
  if (!search) return '';
  return search.startsWith('?') ? search : '?' + search;
}

function hasCatalogOfferParams(search: string): boolean {
  if (!search) return false;
  const params = new URLSearchParams(search);
  return Boolean(params.get('hoc-thu') || params.get('goi'));
}

export function isStudentPreEnrollmentPath(pathname: string): boolean {
  const clean = normalizePath(pathname);
  return clean === studentPreEnrollmentPath || clean.startsWith(studentPreEnrollmentPath + '/');
}

export function resolvePreEnrollmentRedirect(pathname: string, search = ''): string | null {
  const clean = normalizePath(pathname);
  const qs = normalizeSearch(search);

  if (clean === studentPreEnrollmentPath) {
    return hasCatalogOfferParams(qs) ? studentPreEnrollmentCatalogPath + qs : null;
  }
  if (clean === studentPreEnrollmentCatalogPath) {
    return null;
  }
  if (clean.startsWith(studentPreEnrollmentTeacherBasePath + '/')) {
    return null;
  }
  if (clean === '/student/khoa-hoc' || clean === '/student/mua-buoi-dau') {
    return studentPreEnrollmentCatalogPath + qs;
  }
  if (clean === '/student') {
    return hasCatalogOfferParams(qs)
      ? studentPreEnrollmentCatalogPath + qs
      : studentPreEnrollmentPath;
  }
  if (clean.startsWith('/student/')) {
    return studentPreEnrollmentPath;
  }
  return null;
}

export function resolveEnrolledRedirect(pathname: string, search = ''): string | null {
  const clean = normalizePath(pathname);
  if (!isStudentPreEnrollmentPath(clean)) return null;
  const qs = normalizeSearch(search);

  if (clean === studentPreEnrollmentCatalogPath) {
    return '/student/khoa-hoc' + qs;
  }
  if (clean === studentPreEnrollmentRoadmapPath) {
    return '/student/lo-trinh' + qs;
  }
  if (clean === studentPreEnrollmentPath && hasCatalogOfferParams(qs)) {
    return '/student/khoa-hoc' + qs;
  }
  return '/student';
}

const ENROLLMENT_GATE_CACHE_TTL_MS = 30_000;
const ENROLLMENT_GATE_FAILURE_COOLDOWN_MS = 5_000;

let cachedEnrollmentStatus:
  { userId: string; hasEnrollment: boolean; expiresAt: number } | undefined;
let cachedFailureCooldown: { userId: string; expiresAt: number } | undefined;
let lastKnownEnrollmentStatus: { userId: string; hasEnrollment: boolean | null } | undefined;
let enrollmentInFlight:
  | {
      userId: string;
      promise: Promise<boolean | null>;
      controller: AbortController;
      callers: number;
      generation: number;
    }
  | undefined;
let enrollmentGateGeneration = 0;
let storeVersion = 0;
let dispatchingOwnChangeEvent = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  storeVersion += 1;
  listeners.forEach((listener) => listener());
}

function getStoreVersion() {
  return storeVersion;
}

function revalidateStudentEnrollmentGateInBackground() {
  enrollmentGateGeneration += 1;
  cachedEnrollmentStatus = undefined;
  cachedFailureCooldown = undefined;
  if (enrollmentInFlight) {
    enrollmentInFlight.controller.abort();
    enrollmentInFlight = undefined;
  }
  notifyListeners();
}

function handleExternalEnrollmentsChanged() {
  if (dispatchingOwnChangeEvent || isSessionLogoutInProgress()) return;
  revalidateStudentEnrollmentGateInBackground();
}

function subscribeEnrollmentGate(listener: () => void) {
  if (listeners.size === 0 && typeof window !== 'undefined') {
    window.addEventListener('fluentduo:enrollments-changed', handleExternalEnrollmentsChanged);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('fluentduo:enrollments-changed', handleExternalEnrollmentsChanged);
    }
  };
}

export function getCachedStudentHasEnrollment(userId: string): boolean | undefined {
  if (
    cachedEnrollmentStatus &&
    cachedEnrollmentStatus.userId === userId &&
    cachedEnrollmentStatus.expiresAt > Date.now()
  ) {
    return cachedEnrollmentStatus.hasEnrollment;
  }
  return undefined;
}

function getLastKnownStudentHasEnrollment(userId: string): boolean | null | undefined {
  if (lastKnownEnrollmentStatus && lastKnownEnrollmentStatus.userId === userId) {
    return lastKnownEnrollmentStatus.hasEnrollment;
  }
  return undefined;
}

function hasActiveFailureCooldown(userId: string): boolean {
  return Boolean(
    cachedFailureCooldown &&
    cachedFailureCooldown.userId === userId &&
    cachedFailureCooldown.expiresAt > Date.now(),
  );
}

export function invalidateStudentEnrollmentGateCache() {
  enrollmentGateGeneration += 1;
  cachedEnrollmentStatus = undefined;
  cachedFailureCooldown = undefined;
  lastKnownEnrollmentStatus = undefined;
  if (enrollmentInFlight) {
    enrollmentInFlight.controller.abort();
    enrollmentInFlight = undefined;
  }
  if (!isSessionLogoutInProgress()) {
    notifyListeners();
  }
}

export function notifyStudentEnrollmentsChanged() {
  if (typeof window === 'undefined') return;
  dispatchingOwnChangeEvent = true;
  try {
    window.dispatchEvent(new Event('fluentduo:enrollments-changed'));
  } finally {
    dispatchingOwnChangeEvent = false;
  }
}

export function markStudentEnrolled(userId: string, options?: { silent?: boolean }) {
  enrollmentGateGeneration += 1;
  if (enrollmentInFlight) {
    enrollmentInFlight.controller.abort();
    enrollmentInFlight = undefined;
  }
  cachedFailureCooldown = undefined;
  cachedEnrollmentStatus = {
    userId,
    hasEnrollment: true,
    expiresAt: Date.now() + ENROLLMENT_GATE_CACHE_TTL_MS,
  };
  lastKnownEnrollmentStatus = { userId, hasEnrollment: true };
  if (options?.silent) return;
  notifyListeners();
  notifyStudentEnrollmentsChanged();
}

registerSessionCacheClearer(invalidateStudentEnrollmentGateCache);

export function loadStudentHasEnrollment(
  userId: string,
  signal?: AbortSignal,
  options?: { force?: boolean },
): Promise<boolean | null> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  if (isSessionLogoutInProgress()) {
    return Promise.resolve(
      lastKnownEnrollmentStatus?.userId === userId ? lastKnownEnrollmentStatus.hasEnrollment : null,
    );
  }
  if (!options?.force) {
    const cached = getCachedStudentHasEnrollment(userId);
    if (cached !== undefined) {
      return Promise.resolve(cached);
    }
  } else {
    revalidateStudentEnrollmentGateInBackground();
  }

  let entry = enrollmentInFlight;
  if (entry && entry.userId !== userId) {
    entry.controller.abort();
    enrollmentInFlight = undefined;
    entry = undefined;
  }

  if (!entry) {
    const generation = enrollmentGateGeneration;
    const controller = new AbortController();
    const created = {
      userId,
      controller,
      callers: 0,
      generation,
      promise: Promise.resolve<boolean | null>(null),
    };
    created.promise = request<Output<'/api/v1/enrollments'>>('/enrollments?role=student&limit=1', {
      signal: controller.signal,
    })
      .then((res): boolean | null => {
        if (!Array.isArray(res?.items)) {
          if (enrollmentGateGeneration === generation) {
            cachedFailureCooldown = {
              userId,
              expiresAt: Date.now() + ENROLLMENT_GATE_FAILURE_COOLDOWN_MS,
            };
            lastKnownEnrollmentStatus = { userId, hasEnrollment: null };
            notifyListeners();
          }
          return null;
        }
        const hasEnrollment = res.items.length > 0;
        if (enrollmentGateGeneration === generation) {
          cachedFailureCooldown = undefined;
          cachedEnrollmentStatus = {
            userId,
            hasEnrollment,
            expiresAt: Date.now() + ENROLLMENT_GATE_CACHE_TTL_MS,
          };
          lastKnownEnrollmentStatus = { userId, hasEnrollment };
          notifyListeners();
        }
        return hasEnrollment;
      })
      .catch((error: unknown): boolean | null => {
        if (controller.signal.aborted) throw error;
        if (enrollmentGateGeneration === generation) {
          cachedFailureCooldown = {
            userId,
            expiresAt: Date.now() + ENROLLMENT_GATE_FAILURE_COOLDOWN_MS,
          };
          if (lastKnownEnrollmentStatus?.userId !== userId) {
            lastKnownEnrollmentStatus = { userId, hasEnrollment: null };
          }
          notifyListeners();
        }
        return null;
      })
      .finally(() => {
        if (enrollmentInFlight === created) {
          enrollmentInFlight = undefined;
        }
      });
    entry = created;
    enrollmentInFlight = entry;
  }

  entry.callers += 1;
  const activeEntry = entry;
  return new Promise<boolean | null>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeEntry.callers = Math.max(0, activeEntry.callers - 1);
      if (activeEntry.callers === 0) {
        activeEntry.controller.abort();
        if (enrollmentInFlight === activeEntry) {
          enrollmentInFlight = undefined;
        }
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    activeEntry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export type StudentEnrollmentGateState =
  | { state: 'loading'; hasEnrollment: undefined }
  | { state: 'ready'; hasEnrollment: boolean | null };

export function useStudentEnrollmentGate(
  userId: string,
  enabled = true,
): StudentEnrollmentGateState {
  const version = useSyncExternalStore(subscribeEnrollmentGate, getStoreVersion, getStoreVersion);

  const fresh = enabled ? getCachedStudentHasEnrollment(userId) : true;
  const lastKnown = enabled ? getLastKnownStudentHasEnrollment(userId) : true;
  const needsRevalidation =
    enabled &&
    !isSessionLogoutInProgress() &&
    fresh === undefined &&
    !hasActiveFailureCooldown(userId);

  useEffect(() => {
    if (!needsRevalidation) return;
    const controller = new AbortController();
    void loadStudentHasEnrollment(userId, controller.signal).catch(() => undefined);
    return () => controller.abort();
  }, [needsRevalidation, userId, version]);

  if (!enabled) {
    return { state: 'ready', hasEnrollment: true };
  }
  if (fresh !== undefined) {
    return { state: 'ready', hasEnrollment: fresh };
  }
  if (lastKnown !== undefined) {
    return { state: 'ready', hasEnrollment: lastKnown };
  }
  return { state: 'loading', hasEnrollment: undefined };
}
