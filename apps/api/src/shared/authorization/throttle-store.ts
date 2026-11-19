import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../database/database';
import { AppError } from '../errors/app-error';

const RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_PURGE_ROWS = 1000;
const MAX_THROTTLE_KEYS = 10000;
const THROTTLE_PURGE_LOCK = 741902314;
const THROTTLE_KEY_LOCK_NS = 741902315;

export const AUTH_FAILURE_LIMIT = 60;
export const AUTH_FAILURE_WINDOW_MS = 60 * 1000;
export function authFailureKey(ip: string): string {
  return `auth-fail:ip:${ip}`;
}

export abstract class ThrottleStore {
  /** Count hits for key within (now - windowMs, now]. */
  abstract count(key: string, windowMs: number, now: number): Promise<number>;
  abstract record(key: string, now: number): Promise<void>;
  abstract hit(key: string, limit: number, windowMs: number, now: number): Promise<void>;
  abstract clear(key: string): Promise<void>;
}

@Injectable()
export class PostgresThrottleStore extends ThrottleStore {
  constructor(@Inject(Database) private readonly db: Database) {
    super();
  }
  async count(key: string, windowMs: number, now: number): Promise<number> {
    const result = await this.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM throttle_hits WHERE key = $1 AND hit_at > $2',
      [key, new Date(now - windowMs)],
    );
    return result.rows[0]?.n ?? 0;
  }
  async record(key: string, now: number): Promise<void> {
    await this.db.query(
      `WITH purge_lock AS MATERIALIZED (
         SELECT pg_try_advisory_xact_lock($4::bigint) AS acquired
       ), expired AS (
         SELECT ctid FROM throttle_hits, purge_lock
         WHERE purge_lock.acquired AND hit_at < $3
         ORDER BY hit_at
         LIMIT ${MAX_PURGE_ROWS}
       ), purged AS (
         DELETE FROM throttle_hits WHERE ctid IN (SELECT ctid FROM expired)
       )
       INSERT INTO throttle_hits (key, hit_at) VALUES ($1, $2)`,
      [key, new Date(now), new Date(now - RETENTION_MS), THROTTLE_PURGE_LOCK],
    );
  }
  async hit(key: string, limit: number, windowMs: number, now: number): Promise<void> {
    const allowed = await this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1::int, hashtext($2))', [
        THROTTLE_KEY_LOCK_NS,
        key,
      ]);
      const result = await tx.query<{ allowed: boolean }>(
        `WITH current_count AS MATERIALIZED (
           SELECT count(*)::int AS n FROM throttle_hits WHERE key = $1 AND hit_at > $2
         ), purge_lock AS MATERIALIZED (
           SELECT pg_try_advisory_xact_lock($6::bigint) AS acquired
           FROM current_count WHERE n < $3
         ), expired AS (
           SELECT ctid FROM throttle_hits, purge_lock
           WHERE purge_lock.acquired AND hit_at < $5
           ORDER BY hit_at
           LIMIT ${MAX_PURGE_ROWS}
         ), purged AS (
           DELETE FROM throttle_hits WHERE ctid IN (SELECT ctid FROM expired)
         ), inserted AS (
           INSERT INTO throttle_hits (key, hit_at)
           SELECT $1, $4 FROM current_count WHERE n < $3
           RETURNING 1
         )
         SELECT EXISTS(SELECT 1 FROM inserted) AS allowed`,
        [
          key,
          new Date(now - windowMs),
          limit,
          new Date(now),
          new Date(now - RETENTION_MS),
          THROTTLE_PURGE_LOCK,
        ],
      );
      return result.rows[0]?.allowed ?? false;
    });
    if (!allowed) throw new AppError(429, 'RATE_LIMITED');
  }
  async clear(key: string): Promise<void> {
    await this.db.query('DELETE FROM throttle_hits WHERE key = $1', [key]);
  }
}

export class MemoryThrottleStore extends ThrottleStore {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly maxKeys = MAX_THROTTLE_KEYS) {
    super();
  }
  private countSync(key: string, windowMs: number, now: number): number {
    const entries = this.hits.get(key);
    if (!entries) return 0;
    const cutoff = now - windowMs;
    return entries.filter((ts) => ts > cutoff).length;
  }
  private recordSync(key: string, now: number): void {
    const retentionCutoff = now - RETENTION_MS;
    if (!this.hits.has(key) && this.hits.size >= this.maxKeys) {
      for (const [entry, times] of this.hits) {
        const fresh = times.filter((ts) => ts >= retentionCutoff);
        if (fresh.length === 0) this.hits.delete(entry);
        else if (fresh.length !== times.length) this.hits.set(entry, fresh);
      }
      if (this.hits.size >= this.maxKeys) throw new AppError(429, 'RATE_LIMITED');
    }
    const existing = (this.hits.get(key) ?? []).filter((ts) => ts >= retentionCutoff);
    existing.push(now);
    this.hits.delete(key);
    this.hits.set(key, existing);
  }
  count(key: string, windowMs: number, now: number): Promise<number> {
    return Promise.resolve(this.countSync(key, windowMs, now));
  }
  record(key: string, now: number): Promise<void> {
    try {
      this.recordSync(key, now);
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error);
    }
  }
  hit(key: string, limit: number, windowMs: number, now: number): Promise<void> {
    try {
      if (this.countSync(key, windowMs, now) >= limit) {
        throw new AppError(429, 'RATE_LIMITED');
      }
      this.recordSync(key, now);
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error);
    }
  }
  clear(key: string): Promise<void> {
    this.hits.delete(key);
    return Promise.resolve();
  }
}

export class Throttle {
  constructor(
    private readonly store: ThrottleStore,
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}
  async check(key: string, now: number, pending = 0): Promise<void> {
    const current = await this.store.count(key, this.windowMs, now);
    if (current + pending >= this.limit) throw new AppError(429, 'RATE_LIMITED');
  }
  async record(key: string, now: number): Promise<void> {
    await this.store.record(key, now);
  }
  async hit(key: string, now: number): Promise<void> {
    await this.store.hit(key, this.limit, this.windowMs, now);
  }
  async clear(key: string): Promise<void> {
    await this.store.clear(key);
  }
}
