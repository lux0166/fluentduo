import { Pool } from 'pg';
export class DatabaseTelemetry {
  private readonly pool: Pool;
  private failed = false;
  constructor(
    connectionString: string,
    private readonly runtimeUser: string,
  ) {
    this.pool = new Pool({
      connectionString,
      max: 1,
      connectionTimeoutMillis: 3000,
      statement_timeout: 3000,
    });
    this.pool.on('error', () => {
      this.failed = true;
    });
  }
  async validate() {
    const row = (
      await this.pool.query<{ allowed: boolean }>(
        "SELECT rolsuper OR pg_has_role(current_user,'pg_read_all_stats','MEMBER') AS allowed FROM pg_roles WHERE rolname=current_user",
      )
    ).rows[0];
    if (!row?.allowed)
      throw new Error(
        'Monitoring credential needs stats visibility; runtime credentials remain unchanged',
      );
  }
  async sample() {
    if (this.failed) throw new Error('Monitoring connection failed');
    const row = (
      await this.pool.query<{
        runtime_connections: number;
        active: number;
        lock_waiters: number;
        max_blocked_query_age_ms: number;
      }>(
        `SELECT count(*)::int AS runtime_connections,count(*) FILTER(WHERE state='active')::int AS active,count(*) FILTER(WHERE wait_event_type='Lock')::int AS lock_waiters,COALESCE(max(EXTRACT(EPOCH FROM(clock_timestamp()-query_start))*1000) FILTER(WHERE wait_event_type='Lock'),0)::float8 AS max_blocked_query_age_ms FROM pg_stat_activity WHERE datname=current_database() AND usename=$1`,
        [this.runtimeUser],
      )
    ).rows[0];
    if (!row) throw new Error('Missing PostgreSQL activity snapshot');
    return row;
  }
  async totals() {
    return (
      await this.pool.query<{
        commits: number;
        rollbacks: number;
        deadlocks: number;
        temp_bytes: number;
        blocks_hit: number;
        blocks_read: number;
      }>(
        'SELECT xact_commit AS commits,xact_rollback AS rollbacks,deadlocks,temp_bytes,blks_hit AS blocks_hit,blks_read AS blocks_read FROM pg_stat_database WHERE datname=current_database()',
      )
    ).rows[0];
  }
  async dataset() {
    const tables = (
      await this.pool.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      )
    ).rows;
    const counts: Record<string, number> = {};
    for (const table of tables) {
      if (!/^[a-z_]+$/.test(table.tablename)) throw new Error('Unexpected catalog identifier');
      counts[table.tablename] =
        (
          await this.pool.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM public."${table.tablename}"`,
          )
        ).rows[0]?.n ?? 0;
    }
    return counts;
  }
  async environment() {
    return (
      await this.pool.query<{
        postgres: string;
        shared_buffers: string;
        max_connections: string;
        synchronous_commit: string;
        fsync: string;
        full_page_writes: string;
        track_activities: string;
      }>(
        "SELECT current_setting('server_version') AS postgres,current_setting('shared_buffers') AS shared_buffers,current_setting('max_connections') AS max_connections,current_setting('synchronous_commit') AS synchronous_commit,current_setting('fsync') AS fsync,current_setting('full_page_writes') AS full_page_writes,current_setting('track_activities') AS track_activities",
      )
    ).rows[0];
  }
  async invariants() {
    return (
      await this.pool.query<{
        invalid_balances: number;
        overlaps: number;
        duplicate_reserves: number;
      }>(
        `SELECT (SELECT count(*)::int FROM (SELECT enrollment_id FROM credit_entries GROUP BY enrollment_id HAVING sum(available_delta)<0 OR sum(reserved_delta)<0 OR sum(consumed_delta)<0) b) AS invalid_balances,
      (SELECT count(*)::int FROM lesson_details a JOIN lesson_details b ON a.id<b.id AND (a.student_id=b.student_id OR a.teacher_id=b.teacher_id) AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at WHERE a.status<>'cancelled' AND b.status<>'cancelled') AS overlaps,
      (SELECT count(*)::int FROM (SELECT lesson_id FROM credit_entries WHERE kind='reserve' GROUP BY lesson_id HAVING count(*)>1) r) AS duplicate_reserves`,
      )
    ).rows[0];
  }
  async close() {
    await this.pool.end();
  }
}
