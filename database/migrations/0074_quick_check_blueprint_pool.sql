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
        'quick-check-v6'
    ));
