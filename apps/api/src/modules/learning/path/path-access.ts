import type { SqlClient } from '../../../shared/database/database';

// All error read projections use the fixed alias e for their immutable source context.
export const LEARNING_ERROR_SOURCE_VALID_SQL = `((e.submission_id IS NOT NULL AND EXISTS(SELECT 1 FROM submissions src WHERE src.id=e.submission_id AND src.version=e.source_version AND src.reviewed_at IS NOT NULL))
  OR (e.lesson_id IS NOT NULL AND EXISTS(SELECT 1 FROM lesson_notes src WHERE src.lesson_id=e.lesson_id AND src.version=e.source_version)))`;

export async function lockEvidence(
  sql: SqlClient,
  sourceKind: 'submission' | 'assessment' | 'lesson',
  sourceId: string,
): Promise<void> {
  if (sourceKind === 'submission') {
    const row = (
      await sql.query<{ assignment_id: string }>(
        'SELECT assignment_id FROM submissions WHERE id=$1',
        [sourceId],
      )
    ).rows[0];
    if (row)
      await sql.query('SELECT id FROM assignments WHERE id=$1 FOR SHARE', [row.assignment_id]);
    await sql.query('SELECT id FROM submissions WHERE id=$1 FOR SHARE', [sourceId]);
  } else if (sourceKind === 'assessment')
    await sql.query('SELECT id FROM assessments WHERE id=$1 FOR SHARE', [sourceId]);
  else
    await sql.query('SELECT lesson_id FROM lesson_notes WHERE lesson_id=$1 FOR SHARE', [sourceId]);
}

export async function sourceCheck(
  sql: SqlClient,
  enrollmentId: string,
  kind: 'submission' | 'assessment' | 'lesson',
  id: string,
  version: number,
): Promise<boolean> {
  if (kind === 'submission')
    return (
      (
        await sql.query(
          `SELECT s.id FROM submissions s JOIN assignments a ON a.id=s.assignment_id WHERE s.id=$1 AND a.enrollment_id=$2 AND s.version=$3 AND s.reviewed_at IS NOT NULL`,
          [id, enrollmentId, version],
        )
      ).rowCount === 1
    );
  if (kind === 'assessment')
    return (
      (
        await sql.query(
          `SELECT a.id FROM assessments a WHERE a.id=$1 AND a.enrollment_id=$2 AND a.version=$3 AND a.status='published'
    AND NOT EXISTS(SELECT 1 FROM assessment_corrections c JOIN assessments successor ON successor.id=c.assessment_id WHERE c.supersedes_id=a.id AND successor.status='published')`,
          [id, enrollmentId, version],
        )
      ).rowCount === 1
    );
  return (
    (
      await sql.query(
        `SELECT n.lesson_id FROM lesson_notes n JOIN lessons l ON l.id=n.lesson_id
    WHERE n.lesson_id=$1 AND l.enrollment_id=$2 AND n.version=$3`,
        [id, enrollmentId, version],
      )
    ).rowCount === 1
  );
}
