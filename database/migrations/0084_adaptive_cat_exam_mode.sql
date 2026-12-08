-- Adaptive CAT (1-PL Rasch cross-track) exam attempt mode and state persistence.

ALTER TABLE exam_attempts
    DROP CONSTRAINT IF EXISTS exam_attempts_attempt_mode_check;

ALTER TABLE exam_attempts
    ADD CONSTRAINT exam_attempts_attempt_mode_check
        CHECK (attempt_mode IN ('exam', 'practice', 'retry_wrong', 'adaptive'));

ALTER TABLE exam_attempts
    ADD COLUMN IF NOT EXISTS adaptive_state JSONB NULL;
