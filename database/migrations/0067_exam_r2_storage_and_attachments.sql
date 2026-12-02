-- Offload exam question payloads and attempt answers/grading blobs to Cloudflare R2
-- and store binary exam attachments (PDF, audio, images) metadata in PostgreSQL.

ALTER TABLE exam_papers
    ADD COLUMN IF NOT EXISTS content_r2_key TEXT NULL,
    ADD COLUMN IF NOT EXISTS content_sha256 TEXT NULL CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$');

ALTER TABLE exam_attempts
    ADD COLUMN IF NOT EXISTS answers_r2_key TEXT NULL,
    ADD COLUMN IF NOT EXISTS answers_sha256 TEXT NULL CHECK (answers_sha256 IS NULL OR answers_sha256 ~ '^[0-9a-f]{64}$'),
    ADD COLUMN IF NOT EXISTS grading_r2_key TEXT NULL,
    ADD COLUMN IF NOT EXISTS grading_sha256 TEXT NULL CHECK (grading_sha256 IS NULL OR grading_sha256 ~ '^[0-9a-f]{64}$');

CREATE TABLE IF NOT EXISTS exam_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    paper_id UUID NOT NULL REFERENCES exam_papers(id) ON DELETE CASCADE,
    question_id UUID NULL REFERENCES exam_questions(id) ON DELETE CASCADE,
    uploaded_by UUID NOT NULL REFERENCES users(id),
    file_name TEXT NOT NULL CHECK (char_length(btrim(file_name)) BETWEEN 1 AND 180),
    mime_type TEXT NOT NULL CHECK (char_length(btrim(mime_type)) BETWEEN 1 AND 128),
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
    sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    r2_key TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ NULL,
    deleted_by UUID NULL REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS exam_attachments_paper_active_idx
    ON exam_attachments (paper_id, created_at ASC, id ASC)
    WHERE deleted_at IS NULL;

GRANT SELECT ON exam_attachments TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON exam_attachments TO app_writer;
