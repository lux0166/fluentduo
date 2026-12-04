import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';

const MIGRATION_0079_PATH = resolve('database/migrations/0079_pce_release2_lesson_loop.sql');

function assertBalancedSql(sql: string, name: string): void {
  const withoutComments = sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  let parenDepth = 0;
  let inSingleQuote = false;
  for (let i = 0; i < withoutComments.length; i += 1) {
    const ch = withoutComments[i];
    if (ch === "'") {
      if (inSingleQuote && withoutComments[i + 1] === "'") {
        i += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      continue;
    }
    if (inSingleQuote) continue;
    if (ch === '(') parenDepth += 1;
    if (ch === ')') parenDepth -= 1;
    assert.ok(parenDepth >= 0, `${name}: unexpected closing parenthesis at offset ${i}`);
  }
  assert.equal(inSingleQuote, false, `${name}: unclosed single-quoted string`);
  assert.equal(parenDepth, 0, `${name}: unbalanced parentheses (depth=${parenDepth})`);
  const dollarTags = sql.match(/\$[a-zA-Z_]*\$/g) ?? [];
  assert.equal(dollarTags.length % 2, 0, `${name}: unbalanced dollar-quoted blocks`);
}

test('0079_pce_release2_lesson_loop.sql is syntactically balanced and idempotently adds Release 2 Stage 3-4 columns, FKs, and indexes', async () => {
  const sql = await readFile(MIGRATION_0079_PATH, 'utf8');
  assertBalancedSql(sql, '0079');

  // 1. Idempotent enrollments.auto_release_remedial toggle
  assert.match(
    sql,
    /ALTER\s+TABLE\s+enrollments[\s\S]*ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+auto_release_remedial\s+BOOLEAN\s+NOT\s+NULL\s+DEFAULT\s+FALSE/i,
  );

  // 2. learning_packages Release 2 columns + FKs
  assert.match(sql, /ALTER\s+TABLE\s+learning_packages/i);
  assert.match(
    sql,
    /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+booked_lesson_id\s+UUID\s+NULL\s+REFERENCES\s+lessons\s*\(\s*id\s*\)\s+ON\s+DELETE\s+SET\s+NULL/i,
  );
  assert.match(
    sql,
    /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+version\s+INTEGER\s+NOT\s+NULL\s+DEFAULT\s+1/i,
  );
  assert.match(
    sql,
    /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+synced_assignment_id\s+UUID\s+NULL\s+REFERENCES\s+assignments\s*\(\s*id\s*\)\s+ON\s+DELETE\s+SET\s+NULL/i,
  );

  // 3. Partial retrieval/review indexes with IF NOT EXISTS
  assert.match(
    sql,
    /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_learning_packages_booked_lesson_stage\s+ON\s+learning_packages\s*\(\s*booked_lesson_id\s*,\s*stage\s*,\s*created_at\s+DESC\s*\)\s+WHERE\s+booked_lesson_id\s+IS\s+NOT\s+NULL/i,
  );
  assert.match(
    sql,
    /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_learning_packages_enrollment_review\s+ON\s+learning_packages\s*\(\s*enrollment_id\s*,\s*review_status\s*,\s*created_at\s+DESC\s*\)\s+WHERE\s+enrollment_id\s+IS\s+NOT\s+NULL/i,
  );
  assert.match(
    sql,
    /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_learning_packages_synced_assignment\s+ON\s+learning_packages\s*\(\s*synced_assignment_id\s*\)\s+WHERE\s+synced_assignment_id\s+IS\s+NOT\s+NULL/i,
  );

  // 4. Every DDL statement uses IF NOT EXISTS (no destructive DROP / TRUNCATE)
  assert.doesNotMatch(sql, /\bDROP\s+(?:TABLE|COLUMN|INDEX)\b/i);
  assert.doesNotMatch(sql, /\bTRUNCATE\b/i);
});
