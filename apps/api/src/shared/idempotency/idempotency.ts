import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Database } from '../database/database';
import type { Transaction } from '../database/database';
import type { Actor } from '../authorization/actor';
import { AppError } from '../errors/app-error';

export interface ApiResult {
  status: number;
  body: unknown;
}
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new AppError(422, 'INVALID_JSON_VALUE');
    return encoded;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value)
    .filter((key) => Reflect.get(value, key) !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(Reflect.get(value, key))}`)
    .join(',')}}`;
}

@Injectable()
export class Idempotency implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(Idempotency.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private cleaning = false;
  constructor(@Inject(Database) private readonly db: Database) {}
  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.cleanup();
    }, 60_000);
    this.timer.unref();
  }
  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
  private async cleanup(): Promise<void> {
    if (this.cleaning) return;
    this.cleaning = true;
    try {
      await this.purgeExpired();
    } catch {
      this.logger.error('Expired idempotency cleanup failed');
    } finally {
      this.cleaning = false;
    }
  }
  async purgeExpired(): Promise<number> {
    const result = await this.db.query(
      `WITH expired AS (
        SELECT actor_id,request_scope,key FROM idempotency_records
        WHERE expires_at<=CURRENT_TIMESTAMP ORDER BY expires_at,actor_id,request_scope,key
        LIMIT 1000 FOR UPDATE SKIP LOCKED
      ) DELETE FROM idempotency_records record USING expired
      WHERE record.actor_id=expired.actor_id AND record.request_scope=expired.request_scope AND record.key=expired.key`,
    );
    return result.rowCount ?? 0;
  }
  async hasActiveRecord(actor: Actor, scope: string, key: unknown): Promise<boolean> {
    const validKey = z.uuid().safeParse(key);
    if (!validKey.success) throw new AppError(422, 'IDEMPOTENCY_KEY_REQUIRED');
    const result = await this.db.query(
      `SELECT 1
       FROM idempotency_records
       WHERE actor_id=$1 AND request_scope=$2 AND key=$3 AND expires_at > CURRENT_TIMESTAMP`,
      [actor.id, scope, validKey.data],
    );
    return result.rowCount === 1;
  }

  async lookupReplay(
    actor: Actor,
    scope: string,
    key: unknown,
    body: unknown,
    authorizeReplay: (tx: Transaction) => Promise<void> | void,
  ): Promise<ApiResult | null> {
    const validKey = z.uuid().safeParse(key);
    if (!validKey.success) throw new AppError(422, 'IDEMPOTENCY_KEY_REQUIRED');
    const hash = createHash('sha256').update(canonicalJson(body)).digest('hex');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const row = (
        await tx.query<{
          request_hash: string;
          response_status: number | null;
          response_body: unknown;
          expired: boolean;
        }>(
          `SELECT request_hash,response_status,response_body,expires_at <= CURRENT_TIMESTAMP AS expired
           FROM idempotency_records
           WHERE actor_id=$1 AND request_scope=$2 AND key=$3`,
          [actor.id, scope, validKey.data],
        )
      ).rows[0];
      if (!row || row.expired) return null;
      await authorizeReplay(tx);
      if (row.request_hash !== hash) throw new AppError(409, 'IDEMPOTENCY_MISMATCH');
      if (!row.response_status) throw new AppError(409, 'REQUEST_IN_PROGRESS');
      return { status: row.response_status, body: row.response_body };
    });
  }

  async execute(
    actor: Actor,
    scope: string,
    key: unknown,
    body: unknown,
    work: (tx: Transaction) => Promise<ApiResult>,
    authorizeReplay: (tx: Transaction) => Promise<void> | void,
  ): Promise<ApiResult> {
    const validKey = z.uuid().safeParse(key);
    if (!validKey.success) throw new AppError(422, 'IDEMPOTENCY_KEY_REQUIRED');
    const hash = createHash('sha256').update(canonicalJson(body)).digest('hex');
    return this.db.transaction(async (tx) => {
      for (;;) {
        const claim = await tx.query(
          `INSERT INTO idempotency_records(actor_id, request_scope, key, request_hash, expires_at) VALUES($1,$2,$3,$4,CURRENT_TIMESTAMP+INTERVAL '24 hours') ON CONFLICT DO NOTHING`,
          [actor.id, scope, validKey.data, hash],
        );
        if (claim.rowCount) break;
        const row = (
          await tx.query<{
            request_hash: string;
            response_status: number | null;
            response_body: unknown;
            expired: boolean;
          }>(
            `SELECT request_hash,response_status,response_body,expires_at <= CURRENT_TIMESTAMP AS expired FROM idempotency_records WHERE actor_id=$1 AND request_scope=$2 AND key=$3 FOR UPDATE`,
            [actor.id, scope, validKey.data],
          )
        ).rows[0];
        // Cleanup can delete an expired conflict before this transaction locks it.
        // Reclaim the key rather than returning NOT_FOUND for a valid retry.
        if (!row) continue;
        if (!row.expired) {
          await authorizeReplay(tx);
          if (row.request_hash !== hash) throw new AppError(409, 'IDEMPOTENCY_MISMATCH');
          if (!row.response_status) throw new AppError(409, 'REQUEST_IN_PROGRESS');
          return { status: row.response_status, body: row.response_body };
        }
        await tx.query(
          `UPDATE idempotency_records SET request_hash=$4,response_status=NULL,response_body=NULL,created_at=CURRENT_TIMESTAMP,expires_at=CURRENT_TIMESTAMP+INTERVAL '24 hours' WHERE actor_id=$1 AND request_scope=$2 AND key=$3`,
          [actor.id, scope, validKey.data, hash],
        );
        break;
      }
      const result = await work(tx);
      await tx.query(
        `UPDATE idempotency_records SET response_status=$4,response_body=$5 WHERE actor_id=$1 AND request_scope=$2 AND key=$3`,
        [actor.id, scope, validKey.data, result.status, JSON.stringify(result.body)],
      );
      return result;
    });
  }

  async updateResponseBody(
    tx: Transaction,
    actor: Actor,
    scope: string,
    key: unknown,
    status: number,
    body: unknown,
  ): Promise<void> {
    const validKey = z.uuid().parse(key);
    await tx.query(
      `UPDATE idempotency_records SET response_status=$4,response_body=$5 WHERE actor_id=$1 AND request_scope=$2 AND key=$3`,
      [actor.id, scope, validKey, status, JSON.stringify(body)],
    );
  }
}
