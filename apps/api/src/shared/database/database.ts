import { Inject, Injectable, Optional } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';
import { Pool, types } from 'pg';
import type { PoolClient, QueryResultRow } from 'pg';
import { AppConfig } from '../config/app-config';

types.setTypeParser(20, (input: string) => {
  const value = Number(input);
  if (!Number.isSafeInteger(value)) throw new Error('Database integer exceeds safe numeric range');
  return value;
});

export interface SqlClient {
  query<T extends object = Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export class Transaction implements SqlClient {
  constructor(private readonly client: PoolClient) {}
  query<T extends object = Record<string, unknown>>(sql: string, values: readonly unknown[] = []) {
    return this.client.query<T & QueryResultRow>(sql, [...values]);
  }
}

const SAVEPOINT_NAME_RE = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Executes best-effort SQL inside a PostgreSQL SAVEPOINT when running within a transaction,
 * so a caught query error rolls back only the subtransaction and never poisons the enclosing
 * transaction with PG `25P02` (`current transaction is aborted`).
 * Skips `SAVEPOINT` when invoked directly against a `Database` pool outside a transaction block.
 */
export async function runBestEffortWithSavepoint<T>(
  sql: SqlClient,
  savepoint: string,
  work: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false }> {
  if (!SAVEPOINT_NAME_RE.test(savepoint)) {
    throw new Error(`Invalid savepoint name: ${savepoint}`);
  }
  if (sql instanceof Database) {
    try {
      return { ok: true, value: await work() };
    } catch {
      return { ok: false };
    }
  }

  let savepointActive = false;
  try {
    await sql.query(`SAVEPOINT ${savepoint}`);
    savepointActive = true;
  } catch (error) {
    const pgCode = (error as { code?: unknown } | null)?.code;
    if (pgCode !== '25P01') {
      return { ok: false };
    }
  }

  try {
    const value = await work();
    if (savepointActive) {
      await sql.query(`RELEASE SAVEPOINT ${savepoint}`);
    }
    return { ok: true, value };
  } catch {
    if (savepointActive) {
      try {
        await sql.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await sql.query(`RELEASE SAVEPOINT ${savepoint}`);
      } catch {
        // Best-effort savepoint cleanup if connection or mock is unusable.
      }
    }
    return { ok: false };
  }
}

@Injectable()
export class Database implements SqlClient, OnApplicationShutdown {
  private readonly pool: Pool;
  private readonly liveClients = new Set<object>();
  private onClientsDrained: (() => void) | undefined;
  private shuttingDown = false;
  constructor(@Inject(AppConfig) config: AppConfig, @Optional() pool?: Pool) {
    this.pool =
      pool ??
      new Pool({
        connectionString: config.env.DATABASE_URL,
        max: config.env.DB_POOL_MAX,
        connectionTimeoutMillis: 3000,
        idleTimeoutMillis: 10000,
        statement_timeout: 10000,
      });
    this.pool.on('connect', (client) => {
      this.liveClients.add(client);
    });
    this.pool.on('remove', (client) => {
      this.liveClients.delete(client);
      if (this.liveClients.size === 0 && this.onClientsDrained) {
        const notify = this.onClientsDrained;
        this.onClientsDrained = undefined;
        notify();
      }
    });
    this.pool.on('error', (error: Error & { code?: string }) => {
      if (this.shuttingDown && error?.code === '57P01') return;
      console.error(`Database pool connection error code=${error?.code ?? 'unknown'}`);
    });
  }
  query<T extends object = Record<string, unknown>>(sql: string, values: readonly unknown[] = []) {
    return this.pool.query<T & QueryResultRow>(sql, [...values]);
  }
  getPool(): Pool {
    return this.pool;
  }
  poolSnapshot() {
    return {
      total: this.pool.totalCount,
      idle: this.pool.idleCount,
      waiting: this.pool.waitingCount,
    };
  }
  async transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let destroyClient = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await client.query("SET LOCAL lock_timeout = '2000ms'");
      const result = await work(new Transaction(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        destroyClient = true;
      }
      throw error;
    } finally {
      if (destroyClient) client.release(true);
      else client.release();
    }
  }
  async onApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const drained =
      this.liveClients.size === 0
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 1000);
            timer.unref();
            this.onClientsDrained = () => {
              resolve();
            };
          });
    try {
      await this.pool.end();
      await drained;
    } finally {
      if (timer) clearTimeout(timer);
      this.onClientsDrained = undefined;
    }
  }
}
