import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { expectedPublicTables } from '../helpers/schema';

const MIGRATION_0080_PATH = resolve(
  'database/migrations/0080_pce_release3_adaptive_and_reports.sql',
);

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

test('0080_pce_release3_adaptive_and_reports.sql creates pce_module_evaluations, adaptive/report columns, constraints, indexes, and role grants idempotently', async () => {
  const sql = await readFile(MIGRATION_0080_PATH, 'utf8');
  assertBalancedSql(sql, '0080');

  // 1. pce_module_evaluations table + required columns, FKs, and CHECK constraints
  assert.match(sql, /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+pce_module_evaluations\b/i);
  for (const colPattern of [
    /id\s+UUID\s+PRIMARY\s+KEY\s+DEFAULT\s+gen_random_uuid\(\)/i,
    /framework_id\s+UUID\s+NOT\s+NULL\s+REFERENCES\s+curriculum_frameworks\s*\(\s*id\s*\)\s+ON\s+DELETE\s+CASCADE/i,
    /module_id\s+UUID\s+NOT\s+NULL\s+REFERENCES\s+curriculum_modules\s*\(\s*id\s*\)\s+ON\s+DELETE\s+CASCADE/i,
    /enrollment_id\s+UUID\s+NOT\s+NULL\s+REFERENCES\s+enrollments\s*\(\s*id\s*\)\s+ON\s+DELETE\s+CASCADE/i,
    /student_id\s+UUID\s+NOT\s+NULL\s+REFERENCES\s+users\s*\(\s*id\s*\)\s+ON\s+DELETE\s+CASCADE/i,
    /package_id\s+UUID\s+NULL\s+REFERENCES\s+learning_packages\s*\(\s*id\s*\)\s+ON\s+DELETE\s+SET\s+NULL/i,
    /status\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'draft'/i,
    /'draft'\s*,\s*'assigned'\s*,\s*'submitted'\s*,\s*'graded'/,
    /student_answers_json\s+JSONB\s+NOT\s+NULL\s+DEFAULT\s+'\{\}'::jsonb/i,
    /skill_scores_json\s+JSONB\s+NOT\s+NULL\s+DEFAULT\s+'\{\}'::jsonb/i,
    /overall_score\s+NUMERIC\s*\(\s*5\s*,\s*2\s*\)\s+NULL/i,
    /overall_score\s*>=\s*0\s+AND\s+overall_score\s*<=\s*100/i,
    /achieved_cefr\s+TEXT\s+NULL/i,
    /'A1'\s*,\s*'A2'\s*,\s*'B1'\s*,\s*'B2'\s*,\s*'C1'\s*,\s*'C2'/,
    /mastery_decision\s+TEXT\s+NULL/i,
    /'advance'\s*,\s*'reinforce'\s*,\s*'accelerate'/,
    /adaptation_summary_json\s+JSONB\s+NOT\s+NULL\s+DEFAULT\s+'\{\}'::jsonb/i,
    /next_module_id\s+UUID\s+NULL\s+REFERENCES\s+curriculum_modules\s*\(\s*id\s*\)\s+ON\s+DELETE\s+SET\s+NULL/i,
    /teacher_feedback\s+TEXT\s+NULL/i,
    /graded_by\s+UUID\s+NULL\s+REFERENCES\s+users\s*\(\s*id\s*\)\s+ON\s+DELETE\s+SET\s+NULL/i,
    /submitted_at\s+TIMESTAMPTZ\s+NULL/i,
    /graded_at\s+TIMESTAMPTZ\s+NULL/i,
  ]) {
    assert.match(sql, colPattern, `0080 missing expected column/constraint: ${colPattern}`);
  }

  // 2. Required indexes on pce_module_evaluations
  assert.match(
    sql,
    /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_pce_module_evals_module\s+ON\s+pce_module_evaluations\s*\(\s*module_id\s*,\s*created_at\s+DESC\s*\)/i,
  );
  assert.match(
    sql,
    /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_pce_module_evals_enrollment\s+ON\s+pce_module_evaluations\s*\(\s*enrollment_id\s*,\s*status\s*,\s*created_at\s+DESC\s*\)/i,
  );
  assert.match(
    sql,
    /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_pce_module_evals_student\s+ON\s+pce_module_evaluations\s*\(\s*student_id\s*,\s*created_at\s+DESC\s*\)/i,
  );

  // 3. curriculum_modules adaptive linkage columns
  assert.match(sql, /ALTER\s+TABLE\s+curriculum_modules/i);
  assert.match(
    sql,
    /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+adapted_from_evaluation_id\s+UUID\s+NULL\s+REFERENCES\s+pce_module_evaluations\s*\(\s*id\s*\)\s+ON\s+DELETE\s+SET\s+NULL/i,
  );
  assert.match(sql, /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+adaptation_notes\s+TEXT\s+NULL/i);

  // 4. curriculum_frameworks Stage 6 report & continuation linkage columns
  assert.match(sql, /ALTER\s+TABLE\s+curriculum_frameworks/i);
  assert.match(
    sql,
    /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+final_report_package_id\s+UUID\s+NULL\s+REFERENCES\s+learning_packages\s*\(\s*id\s*\)\s+ON\s+DELETE\s+SET\s+NULL/i,
  );
  assert.match(
    sql,
    /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+continuation_framework_id\s+UUID\s+NULL\s+REFERENCES\s+curriculum_frameworks\s*\(\s*id\s*\)\s+ON\s+DELETE\s+SET\s+NULL/i,
  );

  // 5. Role grants for least-privilege runtime access
  assert.match(sql, /GRANT\s+SELECT\s+ON\s+pce_module_evaluations\s+TO\s+app_reader/i);
  assert.match(
    sql,
    /GRANT\s+SELECT\s*,\s*INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+pce_module_evaluations\s+TO\s+app_writer/i,
  );

  // 6. Non-destructive & registered in schema helper allowlist
  assert.doesNotMatch(sql, /\bDROP\s+(?:TABLE|COLUMN|INDEX)\b/i);
  assert.doesNotMatch(sql, /\bTRUNCATE\b/i);
  assert.ok(
    expectedPublicTables.includes('pce_module_evaluations'),
    'tests/helpers/schema.ts expectedPublicTables must include pce_module_evaluations',
  );
});
