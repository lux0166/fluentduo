import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

const MIGRATION_PATH = resolve('database/migrations/0090_interaction_classroom_push_ratings.sql');

test('0090 migration defines webrtc_p2p classroom, scratchpads, notification deep links, chat attachment FK + debounce, and public reviews + rating backfill', () => {
  const sql = readFileSync(MIGRATION_PATH, 'utf8');

  // 1. Classroom webrtc_p2p provider + heartbeat participant events + scratchpads
  assert.match(sql, /'webrtc_p2p'/);
  assert.match(sql, /'heartbeat'/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS lesson_classroom_scratchpads/i);
  assert.match(sql, /shared_notes/i);
  assert.match(sql, /vocab_items_json/i);
  assert.match(sql, /GRANT SELECT ON lesson_classroom_scratchpads TO app_reader/i);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE ON lesson_classroom_scratchpads TO app_writer/i);

  // 2. Notifications deep-link columns
  assert.match(sql, /ALTER TABLE notifications[\s\S]*ADD COLUMN IF NOT EXISTS action_url/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS entity_type/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS entity_id/i);

  // 3. Chat attachment owner_kind + orphan cleanup + FK + email debounce + activity index
  assert.match(sql, /ADD COLUMN IF NOT EXISTS chat_thread_id/i);
  assert.match(sql, /'chat_thread'/);
  assert.match(sql, /UPDATE chat_messages[\s\S]*SET attachment_id = NULL/i);
  assert.match(
    sql,
    /FOREIGN KEY\s*\(attachment_id\)\s*REFERENCES learning_attachments\(id\)\s*ON DELETE SET NULL/i,
  );
  assert.match(sql, /ADD COLUMN IF NOT EXISTS last_student_email_notified_at/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS last_teacher_email_notified_at/i);
  assert.match(sql, /COALESCE\(last_message_at,\s*created_at\)\s*DESC/i);

  // 4. Lesson feedback public opt-in + teacher_profiles avg_rating/review_count backfill
  assert.match(sql, /ALTER TABLE lesson_feedback[\s\S]*ADD COLUMN IF NOT EXISTS is_public/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS moderation_status/i);
  assert.match(sql, /UPDATE teacher_profiles/i);
  assert.match(sql, /lesson_details/i);
  assert.match(sql, /avg_rating/i);
  assert.match(sql, /review_count/i);
});
