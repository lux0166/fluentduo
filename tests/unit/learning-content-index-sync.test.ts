import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { APPROVED_OPEN_LICENSES } from '../../apps/api/src/modules/exams/content-validation.policy';
import {
  buildExamPaperContentIndexRetireSql,
  buildExamPaperContentIndexUpsertSql,
  LEARNING_CONTENT_INDEX_EXISTS_SQL,
  syncAllPublishedExamPapersToLearningContentIndex,
  syncExamPaperToLearningContentIndex,
  syncExamPapersToLearningContentIndex,
} from '../../apps/api/src/modules/exams/learning-content-index-sync';
import type { SqlClient } from '../../apps/api/src/shared/database/database';

test('syncExamPapersToLearningContentIndex short-circuits on empty or blank IDs without querying DB', async () => {
  let queries = 0;
  const fakeSql: SqlClient = {
    async query<T extends object>() {
      queries += 1;
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const empty = await syncExamPapersToLearningContentIndex(fakeSql, []);
  const blank = await syncExamPapersToLearningContentIndex(fakeSql, ['  ', '']);
  assert.deepEqual(empty, { skipped: false, synced: 0, retired: 0 });
  assert.deepEqual(blank, { skipped: false, synced: 0, retired: 0 });
  assert.equal(queries, 0);
});

test('sync helpers safely skip when learning_content_index does not exist (pre-0078 schema)', async () => {
  const executed: string[] = [];
  const fakeSql: SqlClient = {
    async query<T extends object>(sql: string) {
      executed.push(sql);
      if (sql === LEARNING_CONTENT_INDEX_EXISTS_SQL) {
        return { rows: [{ present: false }] as T[], rowCount: 1 };
      }
      throw new Error(`Unexpected query when table missing: ${sql}`);
    },
  };

  const paperRes = await syncExamPaperToLearningContentIndex(fakeSql, randomUUID());
  const allRes = await syncAllPublishedExamPapersToLearningContentIndex(fakeSql);

  assert.deepEqual(paperRes, { skipped: true, synced: 0, retired: 0 });
  assert.deepEqual(allRes, { skipped: true, synced: 0, retired: 0 });
  assert.equal(executed.length, 2);
});

test('syncExamPapersToLearningContentIndex trims and deduplicates IDs and reports synced and retired counts', async () => {
  const paperA = randomUUID();
  const paperB = randomUUID();
  const capturedCalls: Array<{ sql: string; values: readonly unknown[] | undefined }> = [];

  const fakeSql: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      capturedCalls.push({ sql, values });
      if (sql === LEARNING_CONTENT_INDEX_EXISTS_SQL) {
        return { rows: [{ present: true }] as T[], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO learning_content_index')) {
        return { rows: [{ source_id: paperA }] as T[], rowCount: 1 };
      }
      if (sql.startsWith('UPDATE learning_content_index')) {
        return { rows: [{ source_id: paperB }] as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const result = await syncExamPapersToLearningContentIndex(fakeSql, [
    ` ${paperA} `,
    paperB,
    paperA,
    '\t',
  ]);
  assert.deepEqual(result, { skipped: false, synced: 1, retired: 1 });
  assert.equal(capturedCalls.length, 3);
  assert.deepEqual(capturedCalls[1]?.values, [[paperA, paperB]]);
  assert.deepEqual(capturedCalls[2]?.values, [[paperA, paperB]]);
});

test('SQL builders cover every approved open license, whitespace sanitization, deterministic ordering, and compliance guards', () => {
  const scopedUpsert = buildExamPaperContentIndexUpsertSql(true);
  const fullUpsert = buildExamPaperContentIndexUpsertSql(false);
  const scopedRetire = buildExamPaperContentIndexRetireSql(true);
  const fullRetire = buildExamPaperContentIndexRetireSql(false);

  for (const license of APPROVED_OPEN_LICENSES) {
    assert.ok(
      scopedUpsert.includes(`WHEN '${license.toLowerCase()}' THEN '${license}'`),
      `Missing SQL license mapping for ${license}`,
    );
  }
  assert.match(scopedUpsert, /ON CONFLICT \(source_kind, source_id\) WHERE source_id IS NOT NULL/);
  assert.match(scopedUpsert, /AND ep\.id = ANY\(\$1::uuid\[\]\)/);
  assert.match(scopedUpsert, /ORDER BY ep\.id ASC/);
  assert.match(scopedUpsert, /jsonb_typeof\(elem\.val\) = 'string'/);
  assert.match(scopedUpsert, /FROM exam_questions eq/);
  assert.match(
    scopedUpsert,
    /WHEN rp\.license_approved AND NOT rp\.validation_failed THEN 'verified'/,
  );
  assert.doesNotMatch(fullUpsert, /\$1/);
  assert.match(scopedRetire, /UNNEST\(\$1::uuid\[\]\)/);
  assert.match(scopedRetire, /ORDER BY id ASC/);
  assert.doesNotMatch(fullRetire, /\$1/);
  assert.match(fullRetire, /ORDER BY lci2\.id ASC/);
});
