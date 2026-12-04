import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';

const MIGRATION_0077_PATH = resolve('database/migrations/0077_pce_split_ai_and_curriculum.sql');
const MIGRATION_0078_PATH = resolve(
  'database/migrations/0078_learning_content_index_and_onboarding_modes.sql',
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

test('0077_pce_split_ai_and_curriculum.sql defines split AI settings, enrollments flag, PCE tables, constraints, and grants', async () => {
  const sql = await readFile(MIGRATION_0077_PATH, 'utf8');
  assertBalancedSql(sql, '0077');

  // Split AI runtime settings columns + timeout widening
  assert.match(sql, /ALTER\s+TABLE\s+ai_runtime_settings/i);
  for (const col of [
    'fallback_model',
    'reasoning_effort',
    'audio_provider',
    'audio_api_url',
    'audio_model',
    'audio_tts_model',
    'audio_api_key_encrypted',
  ]) {
    assert.match(
      sql,
      new RegExp(`ADD\\s+COLUMN\\s+IF\\s+NOT\\s+EXISTS\\s+${col}\\b`, 'i'),
      `0077 must add column ${col} idempotently`,
    );
  }
  assert.match(sql, /'minimal'\s*,\s*'low'\s*,\s*'medium'\s*,\s*'high'/);
  assert.match(sql, /'disabled'\s*,\s*'openai_compatible'\s*,\s*'gemini_rest'/);
  assert.match(sql, /DROP\s+CONSTRAINT\s+IF\s+EXISTS\s+ai_runtime_settings_timeout_ms_check/i);
  assert.match(sql, /timeout_ms\s+BETWEEN\s+1000\s+AND\s+120000/i);

  // Enrollments remedial toggle
  assert.match(
    sql,
    /ALTER\s+TABLE\s+enrollments[\s\S]*ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+auto_release_remedial\s+BOOLEAN\s+NOT\s+NULL\s+DEFAULT\s+FALSE/i,
  );

  // 5 PCE tables with IF NOT EXISTS
  for (const table of [
    'curriculum_frameworks',
    'curriculum_modules',
    'curriculum_lessons',
    'learning_packages',
    'learning_package_items',
  ]) {
    assert.match(
      sql,
      new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+${table}\\b`, 'i'),
      `0077 must create table ${table} idempotently`,
    );
  }

  // Key enum CHECK constraints
  assert.match(
    sql,
    /'draft_preview'\s*,\s*'pending_review'\s*,\s*'approved'\s*,\s*'active'\s*,\s*'superseded'/,
  );
  assert.match(sql, /'ai_live'\s*,\s*'deterministic_fallback'/);
  assert.match(
    sql,
    /'outlined'\s*,\s*'generating'\s*,\s*'pending_review'\s*,\s*'approved'\s*,\s*'completed'/,
  );
  assert.match(sql, /'outlined'\s*,\s*'pending_review'\s*,\s*'approved'\s*,\s*'delivered'/);
  assert.match(
    sql,
    /'stage_1_roadmap'\s*,\s*'stage_2_module'\s*,\s*'stage_3_pre_lesson'\s*,\s*'stage_4_remedial'\s*,\s*'stage_5_module_eval'\s*,\s*'stage_6_final_report'/,
  );
  assert.match(
    sql,
    /'syllabus'\s*,\s*'lesson_plan'\s*,\s*'reading'\s*,\s*'audio_dialogue'\s*,\s*'practice'\s*,\s*'assessment'\s*,\s*'competency_report'/,
  );
  assert.match(sql, /'bank_only'\s*,\s*'hybrid'\s*,\s*'ai_only'\s*,\s*'deterministic_fallback'/);
  assert.match(
    sql,
    /'preview_only'\s*,\s*'pending_review'\s*,\s*'approved'\s*,\s*'rejected'\s*,\s*'auto_released'/,
  );
  assert.match(sql, /'retrieved'\s*,\s*'generated'/);

  // Key FKs and uniqueness
  assert.match(sql, /REFERENCES\s+learning_plans\s*\(\s*id\s*\)/i);
  assert.match(sql, /REFERENCES\s+lessons\s*\(\s*id\s*\)/i);
  assert.match(sql, /UNIQUE\s*\(\s*framework_id\s*,\s*module_index\s*\)/i);
  assert.match(sql, /UNIQUE\s*\(\s*module_id\s*,\s*lesson_index\s*\)/i);

  // Role grants
  assert.match(sql, /GRANT\s+SELECT\s+ON[\s\S]*curriculum_frameworks[\s\S]*TO\s+app_reader/i);
  assert.match(
    sql,
    /GRANT\s+SELECT\s*,\s*INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON[\s\S]*learning_package_items[\s\S]*TO\s+app_writer/i,
  );
});

test('0078_learning_content_index_and_onboarding_modes.sql updates onboarding modes, creates learning_content_index with GIN indexes, FK, and idempotent backfill', async () => {
  const sql = await readFile(MIGRATION_0078_PATH, 'utf8');
  assertBalancedSql(sql, '0078');

  // Onboarding modes on first_conversation_sessions
  assert.match(sql, /ALTER\s+TABLE\s+first_conversation_sessions/i);
  assert.match(sql, /ALTER\s+COLUMN\s+admission_id\s+DROP\s+NOT\s+NULL/i);
  assert.match(sql, /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+assessment_mode\b/i);
  assert.match(sql, /'full'\s*,\s*'quick'\s*,\s*'policy_skip'/);
  assert.match(sql, /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+policy_skip_reason\b/i);
  assert.match(sql, /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+ai_profile_summary\b/i);

  // learning_content_index table + constraints
  assert.match(sql, /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+learning_content_index\b/i);
  assert.match(sql, /'exam_paper'\s*,\s*'teaching_resource'\s*,\s*'r2_asset'/);
  assert.match(sql, /'A1'\s*,\s*'A2'\s*,\s*'B1'\s*,\s*'B2'\s*,\s*'C1'\s*,\s*'C2'/);
  assert.match(sql, /'verified'\s*,\s*'draft'\s*,\s*'retired'/);

  // FK from learning_package_items.content_index_id -> learning_content_index(id) ON DELETE SET NULL
  assert.match(
    sql,
    /FOREIGN\s+KEY\s*\(\s*content_index_id\s*\)\s*REFERENCES\s+learning_content_index\s*\(\s*id\s*\)\s*ON\s+DELETE\s+SET\s+NULL/i,
  );

  // Composite retrieval index + GIN indexes
  assert.match(sql, /ON\s+learning_content_index\s*\(\s*cefr_level\s*,\s*review_status/i);
  assert.match(sql, /USING\s+GIN\s*\(\s*skills\s*\)/i);
  assert.match(sql, /USING\s+GIN\s*\(\s*topics\s*\)/i);

  // Idempotent backfill from exam_papers & teaching_resources
  assert.match(sql, /INSERT\s+INTO\s+learning_content_index[\s\S]*FROM\s+exam_papers\b/i);
  assert.match(sql, /INSERT\s+INTO\s+learning_content_index[\s\S]*FROM\s+teaching_resources\b/i);
  assert.match(sql, /ON\s+CONFLICT[\s\S]*DO\s+NOTHING/i);

  // Role grants
  assert.match(sql, /GRANT\s+SELECT\s+ON\s+learning_content_index\s+TO\s+app_reader/i);
  assert.match(
    sql,
    /GRANT\s+SELECT\s*,\s*INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+learning_content_index\s+TO\s+app_writer/i,
  );
});
