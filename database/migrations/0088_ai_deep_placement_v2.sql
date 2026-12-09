-- Support deep AI-generated entry placement assessments ('ai-placement-v2': 30 MCQ + 2 Writing tasks)
-- while keeping legacy quick-check-v1..v6, deep-placement-v1, and ai-placement-v1 rows 100% backward-compatible.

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
        'deep-placement-v1',
        'ai-placement-v1',
        'ai-placement-v2'
    ));

ALTER TABLE first_conversation_assessments
    ADD COLUMN IF NOT EXISTS writing_drafts JSONB NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(writing_drafts) = 'object');

ALTER TABLE first_conversation_assessments
    DROP CONSTRAINT IF EXISTS first_conversation_assessments_ai_snapshot_check;

ALTER TABLE first_conversation_assessments
    ADD CONSTRAINT first_conversation_assessments_ai_snapshot_check
    CHECK (
        blueprint NOT IN ('ai-placement-v1', 'ai-placement-v2')
        OR (ai_exam_snapshot IS NOT NULL AND started_at IS NOT NULL)
    );

ALTER TABLE first_conversation_assessments
    DROP CONSTRAINT IF EXISTS first_conversation_assessments_ai_submitted_check;

ALTER TABLE first_conversation_assessments
    ADD CONSTRAINT first_conversation_assessments_ai_submitted_check
    CHECK (
        blueprint NOT IN ('ai-placement-v1', 'ai-placement-v2')
        OR ((submitted_at IS NULL) = (ai_evaluation IS NULL))
    );

DROP INDEX IF EXISTS first_conversation_assessments_ai_started_idx;

CREATE INDEX first_conversation_assessments_ai_started_idx
    ON first_conversation_assessments (started_at DESC)
    WHERE blueprint IN ('ai-placement-v1', 'ai-placement-v2');
