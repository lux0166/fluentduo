import { AppError } from '../errors/app-error';

const MAX_THROTTLE_KEYS = 10000;
export class RequestThrottle {
  private readonly attempts = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}
  check(key: string, now: number, pending = 0): void {
    const values = this.current(key, now);
    if (values.length + pending >= this.limit) throw new AppError(429, 'RATE_LIMITED');
  }
  record(key: string, now: number): void {
    const values = this.current(key, now);
    if (!this.attempts.has(key) && this.attempts.size >= MAX_THROTTLE_KEYS) {
      for (const [entry, times] of this.attempts) {
        const last = times.at(-1);
        if (last === undefined || last <= now - this.windowMs) this.attempts.delete(entry);
      }
      if (this.attempts.size >= MAX_THROTTLE_KEYS) throw new AppError(429, 'RATE_LIMITED');
    }
    if (values.length < this.limit) values.push(now);
    this.attempts.set(key, values);
  }
  private current(key: string, now: number): number[] {
    const fresh = (this.attempts.get(key) ?? []).filter((value) => value > now - this.windowMs);
    if (fresh.length) this.attempts.set(key, fresh);
    else this.attempts.delete(key);
    return fresh;
  }
}
