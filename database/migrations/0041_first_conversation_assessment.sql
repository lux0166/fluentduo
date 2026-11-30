CREATE TABLE first_conversation_assessments (
    student_id UUID PRIMARY KEY REFERENCES first_conversation_sessions(student_id),
    blueprint TEXT NOT NULL DEFAULT 'quick-check-v1' CHECK (blueprint = 'quick-check-v1'),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    evidence_revision INTEGER NOT NULL DEFAULT 0 CHECK (evidence_revision >= 0),
    listening_answers JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(listening_answers) = 'object'),
    listening_result JSONB CHECK (jsonb_typeof(listening_result) = 'object'),
    consent_at TIMESTAMPTZ,
    consent_mode TEXT CHECK (consent_mode IN ('live', 'fixture')),
    speaking_status TEXT NOT NULL DEFAULT 'not_started'
        CHECK (speaking_status IN ('not_started', 'queued', 'grading', 'scored', 'insufficient', 'failed')),
    speaking_result JSONB CHECK (jsonb_typeof(speaking_result) = 'object'),
    uploads INTEGER NOT NULL DEFAULT 0 CHECK (uploads BETWEEN 0 AND 3),
    job_mode TEXT CHECK (job_mode IN ('live', 'fixture')),
    audio_bytes BYTEA,
    audio_duration INTEGER CHECK (audio_duration BETWEEN 10 AND 90),
    audio_expires_at TIMESTAMPTZ,
    lease_token UUID,
    lease_until TIMESTAMPTZ,
    CHECK ((speaking_status IN ('queued', 'grading')) = (audio_bytes IS NOT NULL)),
    CHECK ((consent_at IS NULL) = (consent_mode IS NULL)),
    CHECK ((audio_bytes IS NULL) = (audio_duration IS NULL)),
    CHECK ((audio_bytes IS NULL) = (job_mode IS NULL)),
    CHECK ((audio_bytes IS NULL) = (audio_expires_at IS NULL)),
    CHECK ((speaking_status = 'grading') = (lease_token IS NOT NULL)),
    CHECK ((lease_token IS NULL) = (lease_until IS NULL)),
    CHECK ((speaking_status = 'scored') = (speaking_result IS NOT NULL))
);

CREATE INDEX first_conversation_assessment_queue_idx
    ON first_conversation_assessments (audio_expires_at, student_id)
    WHERE audio_bytes IS NOT NULL;

GRANT SELECT ON first_conversation_assessments TO app_reader;
GRANT SELECT, INSERT, UPDATE ON first_conversation_assessments TO app_writer;
