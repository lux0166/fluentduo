import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Database } from '../database/database';
import type { Transaction } from '../database/database';
import type { Actor } from '../authorization/actor';
import { AppError, required } from '../errors/app-error';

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
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(Reflect.get(value, key))}`)
    .join(',')}}`;
}

@Injectable()
export class Idempotency {
  constructor(@Inject(Database) private readonly db: Database) {}
  async execute(
    actor: Actor,
    scope: string,
    key: unknown,
    body: unknown,
    work: (tx: Transaction) => Promise<ApiResult>,
    authorizeReplay?: (tx: Transaction) => Promise<void>,
  ): Promise<ApiResult> {
    const validKey = z.uuid().safeParse(key);
    if (!validKey.success) throw new AppError(422, 'IDEMPOTENCY_KEY_REQUIRED');
    const hash = createHash('sha256').update(canonicalJson(body)).digest('hex');
    return this.db.transaction(async (tx) => {
      const claim = await tx.query(
        `INSERT INTO idempotency_records(actor_id, request_scope, key, request_hash, expires_at) VALUES($1,$2,$3,$4,CURRENT_TIMESTAMP+INTERVAL '24 hours') ON CONFLICT DO NOTHING`,
        [actor.id, scope, validKey.data, hash],
      );
      if (!claim.rowCount) {
        const row = required(
          (
            await tx.query<{
              request_hash: string;
              response_status: number | null;
              response_body: unknown;
              expired: boolean;
            }>(
              `SELECT request_hash,response_status,response_body,expires_at <= CURRENT_TIMESTAMP AS expired FROM idempotency_records WHERE actor_id=$1 AND request_scope=$2 AND key=$3 FOR UPDATE`,
              [actor.id, scope, validKey.data],
            )
          ).rows[0],
        );
        if (!row.expired) {
          if (authorizeReplay) await authorizeReplay(tx);
          if (row.request_hash !== hash) throw new AppError(409, 'IDEMPOTENCY_MISMATCH');
          if (!row.response_status) throw new AppError(409, 'REQUEST_IN_PROGRESS');
          return { status: row.response_status, body: row.response_body };
        }
        await tx.query(
          `UPDATE idempotency_records SET request_hash=$4,response_status=NULL,response_body=NULL,created_at=CURRENT_TIMESTAMP,expires_at=CURRENT_TIMESTAMP+INTERVAL '24 hours' WHERE actor_id=$1 AND request_scope=$2 AND key=$3`,
          [actor.id, scope, validKey.data, hash],
        );
      }
      const result = await work(tx);
      await tx.query(
        `UPDATE idempotency_records SET response_status=$4,response_body=$5 WHERE actor_id=$1 AND request_scope=$2 AND key=$3`,
        [actor.id, scope, validKey.data, result.status, JSON.stringify(result.body)],
      );
      return result;
    });
  }
}
