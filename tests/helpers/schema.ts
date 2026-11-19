import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationsDirectory = resolve('database/migrations');

export const expectedMigrationFiles = readdirSync(migrationsDirectory)
  .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
  .sort();

export const expectedMigrationCount = expectedMigrationFiles.length;

export const expectedPostV5MigrationFiles = expectedMigrationFiles.filter(
  (name) => !/^000[1-5]_/.test(name),
);

// Expected public tables across all current database migrations. Views such as credit_entries are excluded.
export const expectedPublicTables = [
  'learning_item_lineage',
  'lesson_learning_goals',
  'assignment_learning_goals',
  'learning_goal_evidence',
  'submission_attempts',
  'submission_attempt_reviews',
  'submission_revision_requests',
  'submission_revision_fulfillments',
  'submission_revision_cancellations',
  'reassessment_checkpoints',
  'reassessment_checkpoint_outcomes',
  'reassessment_checkpoint_cancellations',
  'admission_requests',
  'assessment_corrections',
  'assessment_lessons',
  'assessment_scores',
  'assessments',
  'assignment_lessons',
  'assignments',
  'audit_events',
  'courses',
  'credit_movements',
  'enrollments',
  'idempotency_records',
  'learning_plan_items',
  'learning_plans',
  'learning_stage_progress',
  'lesson_feedback',
  'lesson_notes',
  'lessons',
  'notifications',
  'payment_records',
  'schema_migrations',
  'sessions',
  'student_profiles',
  'submissions',
  'teacher_availabilities',
  'teacher_profiles',
  'throttle_hits',
  'user_roles',
  'users',
].sort();
