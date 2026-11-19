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

@Injectable()
export class Database implements SqlClient, OnApplicationShutdown {
  private readonly pool: Pool;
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
    this.pool.on('error', (error: Error & { code?: string }) => {
      console.error(`Database pool connection error code=${error?.code ?? 'unknown'}`);
    });
  }
  query<T extends object = Record<string, unknown>>(sql: string, values: readonly unknown[] = []) {
    return this.pool.query<T & QueryResultRow>(sql, [...values]);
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
    await this.pool.end();
  }
}
