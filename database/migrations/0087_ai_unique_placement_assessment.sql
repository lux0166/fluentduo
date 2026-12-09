-- Support live AI-generated unique entry placement assessments ('ai-placement-v1' / 'ai_unique')
-- while keeping legacy quick-check-v1..v6 and deep-placement-v1 rows 100% backward-compatible.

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
        'ai-placement-v1'
    ));

ALTER TABLE first_conversation_assessments
    ADD COLUMN IF NOT EXISTS ai_exam_snapshot JSONB
        CHECK (ai_exam_snapshot IS NULL OR jsonb_typeof(ai_exam_snapshot) = 'object'),
    ADD COLUMN IF NOT EXISTS ai_evaluation JSONB
        CHECK (ai_evaluation IS NULL OR jsonb_typeof(ai_evaluation) = 'object'),
    ADD COLUMN IF NOT EXISTS ai_generation_fingerprint TEXT
        CHECK (ai_generation_fingerprint IS NULL OR char_length(ai_generation_fingerprint) BETWEEN 16 AND 128);

ALTER TABLE first_conversation_assessments
    DROP CONSTRAINT IF EXISTS first_conversation_assessments_deep_submitted_check;

ALTER TABLE first_conversation_assessments
    ADD CONSTRAINT first_conversation_assessments_deep_submitted_check
    CHECK (blueprint <> 'deep-placement-v1' OR ((submitted_at IS NULL) = (diagnostic_result IS NULL)));

ALTER TABLE first_conversation_assessments
    DROP CONSTRAINT IF EXISTS first_conversation_assessments_ai_snapshot_check;

ALTER TABLE first_conversation_assessments
    ADD CONSTRAINT first_conversation_assessments_ai_snapshot_check
    CHECK (blueprint <> 'ai-placement-v1' OR (ai_exam_snapshot IS NOT NULL AND started_at IS NOT NULL));

ALTER TABLE first_conversation_assessments
    DROP CONSTRAINT IF EXISTS first_conversation_assessments_ai_submitted_check;

ALTER TABLE first_conversation_assessments
    ADD CONSTRAINT first_conversation_assessments_ai_submitted_check
    CHECK (blueprint <> 'ai-placement-v1' OR ((submitted_at IS NULL) = (ai_evaluation IS NULL)));

CREATE INDEX IF NOT EXISTS first_conversation_assessments_ai_started_idx
    ON first_conversation_assessments (started_at DESC)
    WHERE blueprint = 'ai-placement-v1';

CREATE INDEX IF NOT EXISTS first_conversation_assessments_ai_fingerprint_idx
    ON first_conversation_assessments (ai_generation_fingerprint)
    WHERE ai_generation_fingerprint IS NOT NULL;

DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'first_conversation_sessions'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%assessment_mode%'
    LOOP
        EXECUTE format('ALTER TABLE first_conversation_sessions DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE first_conversation_sessions
    ADD CONSTRAINT first_conversation_sessions_assessment_mode_check
    CHECK (assessment_mode IN ('ai_unique', 'full', 'quick', 'policy_skip'));

DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'curriculum_frameworks'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%assessment_mode%'
    LOOP
        EXECUTE format('ALTER TABLE curriculum_frameworks DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE curriculum_frameworks
    ADD CONSTRAINT curriculum_frameworks_assessment_mode_check
    CHECK (assessment_mode IN ('ai_unique', 'full', 'quick', 'policy_skip'));
