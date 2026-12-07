-- Persistent AI / deterministic Pre-lesson Brief 1-1 cache per scheduled lesson.

CREATE TABLE IF NOT EXISTS lesson_pre_briefs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id UUID NOT NULL UNIQUE REFERENCES lessons(id) ON DELETE CASCADE,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    source_fingerprint TEXT NOT NULL CHECK (char_length(source_fingerprint) BETWEEN 16 AND 128),
    metrics_json JSONB NOT NULL DEFAULT '{}'::JSONB,
    brief_json JSONB NOT NULL DEFAULT '{}'::JSONB,
    provider_name TEXT NOT NULL CHECK (char_length(provider_name) BETWEEN 1 AND 64),
    model_name TEXT NOT NULL CHECK (char_length(model_name) BETWEEN 1 AND 128),
    generated_by UUID NULL REFERENCES users(id),
    generated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS lesson_pre_briefs_enrollment_idx
    ON lesson_pre_briefs (enrollment_id, updated_at DESC);

GRANT SELECT ON lesson_pre_briefs TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON lesson_pre_briefs TO app_writer;
