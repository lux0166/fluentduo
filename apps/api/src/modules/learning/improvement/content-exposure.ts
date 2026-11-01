import type { SqlClient } from '../../../shared/database/database';

// All learning-content issuers share this lock across enrollments of a learner.
// Acquire after enrollment authorization/lock, before source/content locks.
export async function lockContentExposure(sql: SqlClient, studentId: string): Promise<void> {
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    `learning-content-exposure:${studentId}`,
  ]);
}
