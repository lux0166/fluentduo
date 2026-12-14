-- Sprint 1 (Classroom Overhaul): Dedicated persistent whiteboard storage for 1-1 lessons.
-- Separate from lesson_classroom_scratchpads to avoid version conflicts during live collaboration.
-- Idempotent and safe on PostgreSQL 18.

CREATE TABLE IF NOT EXISTS lesson_classroom_whiteboards (
    lesson_id UUID PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    strokes_json JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(strokes_json) = 'array'),
    texts_json JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(texts_json) = 'array'),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT ON lesson_classroom_whiteboards TO app_reader;
GRANT SELECT, INSERT, UPDATE ON lesson_classroom_whiteboards TO app_writer;
