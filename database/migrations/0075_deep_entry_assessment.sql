-- Upgrade first_conversation_assessments to support the 40-question, 7-Part Deep Entry Assessment
-- ('deep-placement-v1') while keeping existing legacy quick-check-v1..v6 rows 100% backward-compatible.

ALTER TABLE first_conversation_assessments
    DROP CONSTRAINT IF EXISTS first_conversation_assessments_blueprint_check;

ALTER TABLE first_conversation_assessments
    ADD CONSTRAINT first_conversation_assessments_blueprint_check
    CHECK (blueprint IN (
        'quick-check-v1',
        'quick-check-v2',
        'quick-check-v3',
        'quick-check-v4',
        'quick-check-v5',
        'quick-check-v6',
        'deep-placement-v1'
    ));

ALTER TABLE first_conversation_assessments
    ADD COLUMN IF NOT EXISTS exam_snapshot JSONB
        CHECK (exam_snapshot IS NULL OR jsonb_typeof(exam_snapshot) = 'object'),
    ADD COLUMN IF NOT EXISTS responses JSONB NOT NULL DEFAULT '{}'::JSONB
        CHECK (jsonb_typeof(responses) = 'object'),
    ADD COLUMN IF NOT EXISTS flagged_questions TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    ADD COLUMN IF NOT EXISTS diagnostic_result JSONB
        CHECK (diagnostic_result IS NULL OR jsonb_typeof(diagnostic_result) = 'object'),
    ADD COLUMN IF NOT EXISTS writing_draft TEXT NOT NULL DEFAULT ''
        CHECK (char_length(writing_draft) <= 4000),
    ADD COLUMN IF NOT EXISTS writing_status TEXT NOT NULL DEFAULT 'not_started'
        CHECK (writing_status IN ('not_started', 'submitted', 'scored', 'insufficient', 'failed')),
    ADD COLUMN IF NOT EXISTS writing_result JSONB
        CHECK (writing_result IS NULL OR jsonb_typeof(writing_result) = 'object'),
    ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;

ALTER TABLE first_conversation_assessments
    DROP CONSTRAINT IF EXISTS first_conversation_assessments_flagged_max_check;

ALTER TABLE first_conversation_assessments
    ADD CONSTRAINT first_conversation_assessments_flagged_max_check
    CHECK (coalesce(array_length(flagged_questions, 1), 0) <= 40);

ALTER TABLE first_conversation_assessments
    DROP CONSTRAINT IF EXISTS first_conversation_assessments_deep_snapshot_check;

ALTER TABLE first_conversation_assessments
    ADD CONSTRAINT first_conversation_assessments_deep_snapshot_check
    CHECK (blueprint <> 'deep-placement-v1' OR (exam_snapshot IS NOT NULL AND started_at IS NOT NULL));

ALTER TABLE first_conversation_assessments
    DROP CONSTRAINT IF EXISTS first_conversation_assessments_deep_submitted_check;

ALTER TABLE first_conversation_assessments
    ADD CONSTRAINT first_conversation_assessments_deep_submitted_check
    CHECK ((submitted_at IS NULL) = (diagnostic_result IS NULL));

CREATE INDEX IF NOT EXISTS first_conversation_assessments_deep_started_idx
    ON first_conversation_assessments (started_at DESC)
    WHERE blueprint = 'deep-placement-v1';
