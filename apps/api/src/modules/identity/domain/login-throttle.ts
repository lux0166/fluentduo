import { AppError } from '../../../shared/errors/app-error';
import { MemoryThrottleStore, Throttle } from '../../../shared/authorization/throttle-store';
import type { ThrottleStore } from '../../../shared/authorization/throttle-store';

const MAX_PENDING_KEYS = 10000;
export class LoginThrottle {
  private readonly failures: Throttle;
  private readonly pending = new Map<string, number>();
  constructor(
    store: ThrottleStore = new MemoryThrottleStore(),
    limit = 5,
    windowMs = 5 * 60 * 1000,
  ) {
    this.failures = new Throttle(store, limit, windowMs);
  }
  async begin(keys: string[], now: number): Promise<() => void> {
    const uniqueKeys = [...new Set(keys)];
    if (
      this.pending.size + uniqueKeys.filter((key) => !this.pending.has(key)).length >
      MAX_PENDING_KEYS
    ) {
      throw new AppError(429, 'RATE_LIMITED');
    }
    const priorCounts = new Map<string, number>();
    for (const key of uniqueKeys) {
      const prior = this.pending.get(key) ?? 0;
      priorCounts.set(key, prior);
      this.pending.set(key, prior + 1);
    }
    const releaseKeys = () => {
      for (const key of uniqueKeys) {
        const next = (this.pending.get(key) ?? 1) - 1;
        if (next <= 0) this.pending.delete(key);
        else this.pending.set(key, next);
      }
    };
    try {
      for (const key of uniqueKeys) {
        await this.failures.check(key, now, priorCounts.get(key) ?? 0);
      }
    } catch (error) {
      releaseKeys();
      throw error;
    }
    let complete = false;
    return () => {
      if (complete) return;
      complete = true;
      releaseKeys();
    };
  }
  async failed(keys: string[], now: number): Promise<void> {
    for (const key of keys) await this.failures.record(key, now);
  }
  async clear(keys: string[]): Promise<void> {
    for (const key of keys) await this.failures.clear(key);
  }
}
