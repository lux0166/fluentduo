-- PCE Release 1: Unified 3-mode onboarding (Full / Quick / Policy Skip) without requiring an
-- admission_requests row, unified learning_content_index with GIN skill/topic indexes, FK linkage
-- from learning_package_items, and idempotent backfill from published exam_papers & shared teaching_resources.

ALTER TABLE first_conversation_sessions
    ALTER COLUMN admission_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS assessment_mode TEXT NOT NULL DEFAULT 'full'
        CHECK (assessment_mode IN ('full', 'quick', 'policy_skip')),
    ADD COLUMN IF NOT EXISTS policy_skip_reason TEXT NULL
        CHECK (policy_skip_reason IS NULL OR char_length(policy_skip_reason) <= 500),
    ADD COLUMN IF NOT EXISTS ai_profile_summary JSONB NULL
        CHECK (ai_profile_summary IS NULL OR jsonb_typeof(ai_profile_summary) = 'object');

CREATE TABLE IF NOT EXISTS learning_content_index (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_kind TEXT NOT NULL
        CHECK (source_kind IN ('exam_paper', 'teaching_resource', 'r2_asset')),
    source_id UUID NULL,
    r2_key TEXT NULL,
    mime_type TEXT NOT NULL DEFAULT 'application/json'
        CHECK (char_length(btrim(mime_type)) BETWEEN 1 AND 128),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 240),
    summary TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 1000),
    cefr_level TEXT NOT NULL
        CHECK (cefr_level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    skills TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    topics TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    license TEXT NOT NULL DEFAULT 'FluentDuo-Internal'
        CHECK (char_length(btrim(license)) BETWEEN 1 AND 80),
    source_metadata JSONB NULL
        CHECK (source_metadata IS NULL OR jsonb_typeof(source_metadata) = 'object'),
    validation_summary JSONB NULL
        CHECK (validation_summary IS NULL OR jsonb_typeof(validation_summary) = 'object'),
    review_status TEXT NOT NULL DEFAULT 'verified'
        CHECK (review_status IN ('verified', 'draft', 'retired')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS learning_content_index_retrieval_idx
    ON learning_content_index (cefr_level, review_status, created_at DESC);

CREATE INDEX IF NOT EXISTS learning_content_index_skills_gin_idx
    ON learning_content_index USING GIN (skills);

CREATE INDEX IF NOT EXISTS learning_content_index_topics_gin_idx
    ON learning_content_index USING GIN (topics);

CREATE UNIQUE INDEX IF NOT EXISTS learning_content_index_source_unique_idx
    ON learning_content_index (source_kind, source_id)
    WHERE source_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS learning_content_index_r2_key_idx
    ON learning_content_index (r2_key)
    WHERE r2_key IS NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'learning_package_items_content_index_id_fkey'
          AND conrelid = 'learning_package_items'::regclass
    ) THEN
        ALTER TABLE learning_package_items
            ADD CONSTRAINT learning_package_items_content_index_id_fkey
            FOREIGN KEY (content_index_id)
            REFERENCES learning_content_index(id)
            ON DELETE SET NULL;
    END IF;
END $$;

GRANT SELECT ON learning_content_index TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON learning_content_index TO app_writer;

-- Idempotent backfill: published library exam_papers -> learning_content_index
INSERT INTO learning_content_index (
    source_kind,
    source_id,
    r2_key,
    mime_type,
    title,
    summary,
    cefr_level,
    skills,
    topics,
    license,
    source_metadata,
    validation_summary,
    review_status,
    created_at,
    updated_at
)
SELECT
    'exam_paper',
    ep.id,
    ep.content_r2_key,
    'application/json',
    LEFT(BTRIM(ep.title), 240),
    LEFT(COALESCE(ep.summary, ''), 1000),
    ep.cefr_level,
    COALESCE(ep.focus_skills, ARRAY[]::TEXT[]),
    ARRAY[ep.exam_track, ep.source_type]::TEXT[],
    COALESCE(NULLIF(BTRIM(ep.source_metadata->>'license'), ''), 'FluentDuo-Internal'),
    COALESCE(
        ep.source_metadata,
        jsonb_build_object(
            'publisher', 'FluentDuo',
            'exam_track', ep.exam_track,
            'source_type', ep.source_type,
            'duration_minutes', ep.duration_minutes
        )
    ),
    jsonb_build_object(
        'passed', TRUE,
        'difficulty_ok', TRUE,
        'accuracy_ok', TRUE,
        'copyright_ok', TRUE,
        'rubric_ok', TRUE,
        'summary', 'Backfilled from published exam_papers library'
    ),
    'verified',
    ep.created_at,
    ep.updated_at
FROM exam_papers ep
WHERE ep.status = 'published'
  AND ep.visibility = 'library'
ON CONFLICT (source_kind, source_id) WHERE source_id IS NOT NULL DO NOTHING;

-- Idempotent backfill: active shared_center teaching_resources -> learning_content_index
INSERT INTO learning_content_index (
    source_kind,
    source_id,
    r2_key,
    mime_type,
    title,
    summary,
    cefr_level,
    skills,
    topics,
    license,
    source_metadata,
    validation_summary,
    review_status,
    created_at,
    updated_at
)
SELECT
    'teaching_resource',
    tr.id,
    att.r2_key,
    COALESCE(att.mime_type, 'application/json'),
    LEFT(BTRIM(tr.title), 240),
    LEFT(COALESCE(tr.content_json->>'summary', tr.content_json->>'description', ''), 1000),
    CASE
        WHEN UPPER(BTRIM(COALESCE(tr.cefr_level, ''))) IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')
            THEN UPPER(BTRIM(tr.cefr_level))
        WHEN UPPER(COALESCE(tr.cefr_level, '')) ~ '(A1|A2|B1|B2|C1|C2)'
            THEN (REGEXP_MATCH(UPPER(tr.cefr_level), '(A1|A2|B1|B2|C1|C2)'))[1]
        ELSE 'B1'
    END,
    CASE
        WHEN tr.skill IS NOT NULL THEN ARRAY[tr.skill]::TEXT[]
        ELSE ARRAY[]::TEXT[]
    END,
    ARRAY[tr.kind]::TEXT[],
    'FluentDuo-Internal',
    jsonb_build_object(
        'publisher', 'FluentDuo Teaching Library',
        'kind', tr.kind,
        'owner_id', tr.owner_id,
        'visibility', tr.visibility
    ),
    jsonb_build_object(
        'passed', TRUE,
        'difficulty_ok', TRUE,
        'accuracy_ok', TRUE,
        'copyright_ok', TRUE,
        'rubric_ok', TRUE,
        'summary', 'Backfilled from shared teaching_resources library'
    ),
    'verified',
    tr.created_at,
    tr.updated_at
FROM teaching_resources tr
LEFT JOIN LATERAL (
    SELECT la.r2_key, la.mime_type
    FROM learning_attachments la
    WHERE la.resource_id = tr.id
      AND la.owner_kind = 'library_resource'
      AND la.deleted_at IS NULL
    ORDER BY la.created_at ASC, la.id ASC
    LIMIT 1
) att ON TRUE
WHERE tr.deleted_at IS NULL
  AND tr.visibility = 'shared_center'
ON CONFLICT (source_kind, source_id) WHERE source_id IS NOT NULL DO NOTHING;
