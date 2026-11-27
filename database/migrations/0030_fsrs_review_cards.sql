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
    END;

CREATE INDEX ai_practice_review_cards_due_asc_idx
    ON ai_practice_review_cards(enrollment_id, student_id, status, due_at ASC, id ASC);

CREATE TABLE ai_practice_review_logs (
    id UUID PRIMARY KEY,
    card_id UUID NOT NULL REFERENCES ai_practice_review_cards(id) ON DELETE CASCADE,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    student_id UUID NOT NULL REFERENCES users(id),
    rating TEXT NOT NULL CHECK (rating IN ('again', 'hard', 'good', 'easy')),
    state_before TEXT NOT NULL CHECK (state_before IN ('new', 'learning', 'review', 'relearning')),
    state_after TEXT NOT NULL CHECK (state_after IN ('new', 'learning', 'review', 'relearning')),
    stability_before DOUBLE PRECISION NOT NULL CHECK (stability_before >= 0),
    stability_after DOUBLE PRECISION NOT NULL CHECK (stability_after >= 0),
    difficulty_before DOUBLE PRECISION NOT NULL CHECK (difficulty_before >= 0 AND difficulty_before <= 10),
    difficulty_after DOUBLE PRECISION NOT NULL CHECK (difficulty_after >= 0 AND difficulty_after <= 10),
    elapsed_days INTEGER NOT NULL CHECK (elapsed_days >= 0),
    scheduled_days INTEGER NOT NULL CHECK (scheduled_days >= 0),
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ai_practice_review_logs_card_idx
    ON ai_practice_review_logs(card_id, reviewed_at DESC);

GRANT SELECT ON ai_practice_review_logs TO app_reader;
GRANT INSERT ON ai_practice_review_logs TO app_writer;
