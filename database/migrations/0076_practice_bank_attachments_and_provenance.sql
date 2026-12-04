-- Support system/CLI-imported practice-bank attachments (audio/image/PDF), shared immutable R2
-- asset references across retrieved personalized learning packages, and source/validation metadata.

ALTER TABLE exam_attachments
    ALTER COLUMN uploaded_by DROP NOT NULL;

ALTER TABLE exam_attachments
    DROP CONSTRAINT IF EXISTS exam_attachments_r2_key_key;

CREATE UNIQUE INDEX IF NOT EXISTS exam_attachments_paper_r2_key_active_idx
    ON exam_attachments (paper_id, r2_key)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS exam_attachments_r2_key_active_idx
    ON exam_attachments (r2_key)
    WHERE deleted_at IS NULL;

ALTER TABLE exam_papers
    ADD COLUMN IF NOT EXISTS source_metadata JSONB NULL
        CHECK (source_metadata IS NULL OR jsonb_typeof(source_metadata) = 'object');

CREATE INDEX IF NOT EXISTS exam_papers_retrieval_idx
    ON exam_papers (exam_track, cefr_level, status, visibility)
    WHERE status = 'published' AND visibility = 'library';
