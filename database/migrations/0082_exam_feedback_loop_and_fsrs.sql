-- Phase 2: Exam Rubric AI grading loop, inline post_submit_summary, speaking audio keys, and FSRS exam_error source_type.

ALTER TABLE ai_practice_review_cards
    DROP CONSTRAINT IF EXISTS ai_practice_review_cards_source_type_check,
    ADD CONSTRAINT ai_practice_review_cards_source_type_check
        CHECK (
            source_type IN (
                'lesson_error',
                'lesson_takeaway',
                'ai_practice_error',
                'learner_saved',
                'teacher_pushed',
                'exam_error'
            )
        );

ALTER TABLE exam_attempts
    ADD COLUMN IF NOT EXISTS post_submit_summary JSONB NULL,
    ADD COLUMN IF NOT EXISTS speaking_audio_r2_keys JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS exam_attempts_enrollment_post_submit_idx
    ON exam_attempts (enrollment_id, submitted_at DESC)
    WHERE post_submit_summary IS NOT NULL;
