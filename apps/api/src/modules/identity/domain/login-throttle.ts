import { AppError } from '../../../shared/errors/app-error';
import { RequestThrottle } from './request-throttle';

const MAX_PENDING_KEYS = 10000;
export class LoginThrottle {
  private readonly failures = new RequestThrottle(5, 5 * 60 * 1000);
  private readonly pending = new Map<string, number>();
  begin(keys: string[], now: number): () => void {
    for (const key of keys) this.failures.check(key, now, this.pending.get(key) ?? 0);
    if (this.pending.size + keys.filter((key) => !this.pending.has(key)).length > MAX_PENDING_KEYS)
      throw new AppError(429, 'RATE_LIMITED');
    for (const key of keys) this.pending.set(key, (this.pending.get(key) ?? 0) + 1);
    let complete = false;
    return () => {
      if (complete) return;
      complete = true;
      for (const key of keys) {
        const next = (this.pending.get(key) ?? 1) - 1;
        if (next === 0) this.pending.delete(key);
        else this.pending.set(key, next);
      }
    };
  }
  failed(keys: string[], now: number): void {
    for (const key of keys) this.failures.record(key, now);
  }
}
