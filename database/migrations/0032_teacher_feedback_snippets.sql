CREATE TABLE teacher_feedback_snippets (
    id UUID PRIMARY KEY,
    teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (LENGTH(BTRIM(title)) BETWEEN 1 AND 120),
    body TEXT NOT NULL CHECK (LENGTH(BTRIM(body)) BETWEEN 1 AND 1500),
    skill TEXT CHECK (skill IS NULL OR skill IN ('listening', 'speaking', 'reading', 'writing')),
    category TEXT CHECK (category IS NULL OR LENGTH(BTRIM(category)) BETWEEN 1 AND 60),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX teacher_feedback_snippets_teacher_time_idx
    ON teacher_feedback_snippets (teacher_id, updated_at DESC, id DESC);

GRANT SELECT ON teacher_feedback_snippets TO app_reader;
GRANT INSERT, UPDATE, DELETE ON teacher_feedback_snippets TO app_writer;
