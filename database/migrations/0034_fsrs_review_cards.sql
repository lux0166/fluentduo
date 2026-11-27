-- Add FSRS-6 scheduling state to review cards and extend review logs.
-- Planned deploy-window lock note: migration runner wraps this file in a single transaction,
-- so ALTER TABLE + backfill UPDATE + CREATE INDEX briefly holds an ACCESS EXCLUSIVE lock
-- on ai_practice_review_cards during deployment.

ALTER TABLE ai_practice_review_cards
    ADD COLUMN fsrs_state TEXT NOT NULL DEFAULT 'new' CHECK (fsrs_state IN ('new', 'learning', 'review', 'relearning')),
    ADD COLUMN fsrs_stability DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (fsrs_stability >= 0),
    ADD COLUMN fsrs_difficulty DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (fsrs_difficulty >= 0 AND fsrs_difficulty <= 10),
    ADD COLUMN fsrs_elapsed_days INTEGER NOT NULL DEFAULT 0 CHECK (fsrs_elapsed_days >= 0),
    ADD COLUMN fsrs_scheduled_days INTEGER NOT NULL DEFAULT 0 CHECK (fsrs_scheduled_days >= 0),
    ADD COLUMN fsrs_step INTEGER NOT NULL DEFAULT 0 CHECK (fsrs_step >= 0);

UPDATE ai_practice_review_cards
SET fsrs_state = CASE
        WHEN status = 'mastered' OR repetitions > 0 THEN 'review'
        ELSE 'new'
    END,
    fsrs_stability = CASE
        WHEN status = 'mastered' THEN 30
        WHEN repetitions = 0 THEN 0
        WHEN leitner_box = 1 THEN 1
        WHEN leitner_box = 2 THEN 3
        WHEN leitner_box = 3 THEN 7
        WHEN leitner_box = 4 THEN 14
        ELSE 30
    END,
    fsrs_difficulty = CASE
        WHEN repetitions > 0 THEN 5
        ELSE 0
    END,
    fsrs_scheduled_days = CASE
        WHEN repetitions = 0 THEN 0
        WHEN leitner_box = 1 THEN 1
        WHEN leitner_box = 2 THEN 3
        WHEN leitner_box = 3 THEN 7
        WHEN leitner_box = 4 THEN 14
        ELSE 30
    END,
    version = version + 1;

CREATE INDEX ai_practice_review_cards_due_asc_idx
    ON ai_practice_review_cards(enrollment_id, student_id, status, due_at ASC, id ASC);

ALTER TABLE ai_practice_review_logs
    ADD COLUMN state_before TEXT NOT NULL DEFAULT 'new'
        CHECK (state_before IN ('new', 'learning', 'review', 'relearning')),
    ADD COLUMN state_after TEXT NOT NULL DEFAULT 'learning'
        CHECK (state_after IN ('new', 'learning', 'review', 'relearning')),
    ADD COLUMN stability_before DOUBLE PRECISION NOT NULL DEFAULT 0
        CHECK (stability_before >= 0),
    ADD COLUMN stability_after DOUBLE PRECISION NOT NULL DEFAULT 0
        CHECK (stability_after >= 0),
    ADD COLUMN difficulty_before DOUBLE PRECISION NOT NULL DEFAULT 0
        CHECK (difficulty_before >= 0 AND difficulty_before <= 10),
    ADD COLUMN difficulty_after DOUBLE PRECISION NOT NULL DEFAULT 0
        CHECK (difficulty_after >= 0 AND difficulty_after <= 10),
    ADD COLUMN elapsed_days INTEGER NOT NULL DEFAULT 0
        CHECK (elapsed_days >= 0),
    ADD COLUMN scheduled_days INTEGER NOT NULL DEFAULT 0
        CHECK (scheduled_days >= 0);
