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

// Expected public tables across all current database migrations. Views such as credit_entries and credit_ledger_details are excluded.
export const expectedPublicTables = [
  'ai_consents',
  'ai_jobs',
  'ai_practice_attempt_audio',
  'ai_practice_attempts',
  'ai_practice_conversation_turns',
  'ai_practice_conversations',
  'ai_practice_listening_audio',
  'ai_practice_review_cards',
  'ai_practice_review_logs',
  'ai_practice_sessions',
  'ai_proposal_decisions',
  'assessment_criterion_scores',
  'learning_goal_requirements',
  'learning_item_lineage',
  'learning_kanban_cards',
  'learning_kanban_subtasks',
  'learning_plan_adaptations',
  'lesson_learning_goals',
  'assignment_learning_goals',
  'learning_goal_evidence',
  'lesson_agendas',
  'lesson_error_items',
  'lesson_takeaways',
  'payment_credit_lots',
  'payment_orders',
  'payment_webhook_events',
  'refund_request_allocations',
  'refund_requests',
  'rubric_criteria',
  'rubric_definitions',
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
  'booking_series',
  'courses',
  'credit_movements',
  'enrollments',
  'idempotency_records',
  'learning_plan_items',
  'learning_plans',
  'learning_stage_progress',
  'lesson_feedback',
  'lesson_notes',
  'lesson_reschedules',
  'lesson_series_items',
  'lessons',
  'notifications',
  'payment_records',
  'schema_migrations',
  'sessions',
  'student_profiles',
  'submissions',
  'teacher_availabilities',
  'teacher_feedback_snippets',
  'teacher_profiles',
  'throttle_hits',
  'user_roles',
  'users',
].sort();
