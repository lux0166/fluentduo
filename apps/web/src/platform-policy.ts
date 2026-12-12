import {
  isSessionLogoutTransitionActive,
  registerSessionCacheClearer,
  request,
  useLoad,
} from './api';
import type { Output } from './api';
import {
  formatAllowedMeetingHosts,
  getLatestSchedulingPolicy,
  setLatestSchedulingPolicy,
  type SchedulingPolicySummary,
} from './platform-policy-store';

export {
  formatAllowedMeetingHosts,
  getLatestSchedulingPolicy,
  setLatestSchedulingPolicy,
  type SchedulingPolicySummary,
};

export type PlatformPolicy = Output<'/api/v1/public/policy'>;

const POLICY_CACHE_TTL_MS = 60_000;
let cachedPolicy: { value: PlatformPolicy; expiresAt: number } | undefined;
let policyInFlight:
  | {
      promise: Promise<PlatformPolicy>;
      controller: AbortController;
      callers: number;
      generation: number;
    }
  | undefined;
let policyCacheGeneration = 0;

export function invalidatePlatformPolicyCache() {
  policyCacheGeneration += 1;
  cachedPolicy = undefined;
  setLatestSchedulingPolicy(undefined);
  if (policyInFlight) {
    policyInFlight.controller.abort();
    policyInFlight = undefined;
  }
}

registerSessionCacheClearer(invalidatePlatformPolicyCache);

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isPlatformPolicy(value: unknown): value is PlatformPolicy {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    isNonNegativeNumber(record.min_advance_booking_hours) &&
    isPositiveNumber(record.max_booking_days) &&
    isNonNegativeNumber(record.refund_notice_hours) &&
    isNonNegativeNumber(record.reschedule_notice_hours) &&
    isNonNegativeNumber(record.max_student_reschedules) &&
    isNonNegativeNumber(record.noshow_grace_minutes) &&
    isPositiveNumber(record.standard_lesson_duration_minutes) &&
    isNonNegativeNumber(record.referral_reward_vnd) &&
    isNonNegativeNumber(record.referral_min_order_vnd) &&
    isPositiveNumber(record.referral_valid_days) &&
    Array.isArray(record.allowed_meeting_hosts) &&
    record.allowed_meeting_hosts.every((host) => typeof host === 'string')
  );
}

async function loadPlatformPolicyAttempt(
  signal: AbortSignal,
  allowRetry: boolean,
): Promise<PlatformPolicy> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  if (cachedPolicy && cachedPolicy.expiresAt > Date.now()) {
    return cachedPolicy.value;
  }
  let entry = policyInFlight;
  if (!entry) {
    const generation = policyCacheGeneration;
    const controller = new AbortController();
    const created = {
      controller,
      callers: 0,
      generation,
      promise: Promise.resolve(undefined as unknown as PlatformPolicy),
    };
    created.promise = request<unknown>('/public/policy', { signal: controller.signal })
      .then((value) => {
        if (!isPlatformPolicy(value)) {
          throw new Error('INVALID_PLATFORM_POLICY');
        }
        if (policyCacheGeneration === generation) {
          cachedPolicy = { value, expiresAt: Date.now() + POLICY_CACHE_TTL_MS };
          setLatestSchedulingPolicy(value);
        }
        return value;
      })
      .finally(() => {
        if (policyInFlight === created) policyInFlight = undefined;
      });
    entry = created;
    policyInFlight = entry;
  }
  entry.callers += 1;
  const activeEntry = entry;
  return new Promise<PlatformPolicy>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeEntry.callers = Math.max(0, activeEntry.callers - 1);
      if (activeEntry.callers === 0) {
        activeEntry.controller.abort();
        if (policyInFlight === activeEntry) policyInFlight = undefined;
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    activeEntry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        if (
          allowRetry &&
          !signal.aborted &&
          !isSessionLogoutTransitionActive() &&
          policyCacheGeneration !== activeEntry.generation
        ) {
          loadPlatformPolicyAttempt(signal, false).then(resolve, reject);
          return;
        }
        reject(error);
      },
    );
  });
}

export function loadPlatformPolicy(signal: AbortSignal): Promise<PlatformPolicy> {
  return loadPlatformPolicyAttempt(signal, true);
}

export function usePlatformPolicy() {
  return useLoad('public:platform-policy', loadPlatformPolicy, { retainOnReload: true });
}
