-- PCE Release 1: Split Text/Audio AI runtime settings, enrollments remedial auto-release flag,
-- and dedicated Personalized Content Engine (PCE) progressive curriculum tables.

ALTER TABLE ai_runtime_settings
    ADD COLUMN IF NOT EXISTS fallback_model TEXT NULL
        CHECK (fallback_model IS NULL OR (LENGTH(BTRIM(fallback_model)) BETWEEN 1 AND 120 AND fallback_model = BTRIM(fallback_model))),
    ADD COLUMN IF NOT EXISTS reasoning_effort TEXT NOT NULL DEFAULT 'low'
        CHECK (reasoning_effort IN ('minimal', 'low', 'medium', 'high')),
    ADD COLUMN IF NOT EXISTS audio_provider TEXT NOT NULL DEFAULT 'disabled'
        CHECK (audio_provider IN ('disabled', 'openai_compatible', 'gemini_rest')),
    ADD COLUMN IF NOT EXISTS audio_api_url TEXT NULL
        CHECK (audio_api_url IS NULL OR (LENGTH(audio_api_url) <= 500 AND audio_api_url ~* '^https://')),
    ADD COLUMN IF NOT EXISTS audio_model TEXT NULL
        CHECK (audio_model IS NULL OR (LENGTH(BTRIM(audio_model)) BETWEEN 1 AND 120 AND audio_model = BTRIM(audio_model))),
    ADD COLUMN IF NOT EXISTS audio_tts_model TEXT NULL
        CHECK (audio_tts_model IS NULL OR (LENGTH(BTRIM(audio_tts_model)) BETWEEN 1 AND 120 AND audio_tts_model = BTRIM(audio_tts_model))),
    ADD COLUMN IF NOT EXISTS audio_api_key_encrypted TEXT NULL
        CHECK (audio_api_key_encrypted IS NULL OR LENGTH(audio_api_key_encrypted) <= 2048);

DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'ai_runtime_settings'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%timeout_ms%'
    LOOP
        EXECUTE format('ALTER TABLE ai_runtime_settings DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE ai_runtime_settings
    DROP CONSTRAINT IF EXISTS ai_runtime_settings_timeout_ms_check;

ALTER TABLE ai_runtime_settings
    ADD CONSTRAINT ai_runtime_settings_timeout_ms_check
    CHECK (timeout_ms IS NULL OR timeout_ms BETWEEN 1000 AND 120000);

ALTER TABLE enrollments
    ADD COLUMN IF NOT EXISTS auto_release_remedial BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS curriculum_frameworks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES users(id),
    enrollment_id UUID NULL REFERENCES enrollments(id),
    source_assessment_id UUID NULL,
    assessment_mode TEXT NOT NULL DEFAULT 'full'
        CHECK (assessment_mode IN ('full', 'quick', 'policy_skip')),
    status TEXT NOT NULL DEFAULT 'draft_preview'
        CHECK (status IN ('draft_preview', 'pending_review', 'approved', 'active', 'superseded')),
    entry_cefr TEXT NOT NULL
        CHECK (entry_cefr IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    target_cefr TEXT NOT NULL
        CHECK (target_cefr IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    learner_profile_json JSONB NOT NULL
        CHECK (jsonb_typeof(learner_profile_json) = 'object'),
    roadmap_json JSONB NOT NULL
        CHECK (jsonb_typeof(roadmap_json) = 'object'),
    validation_report_json JSONB NOT NULL
        CHECK (jsonb_typeof(validation_report_json) = 'object'),
    provenance TEXT NOT NULL
        CHECK (provenance IN ('ai_live', 'deterministic_fallback')),
    approved_by UUID NULL REFERENCES users(id),
    approved_at TIMESTAMPTZ NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS curriculum_frameworks_student_status_idx
    ON curriculum_frameworks (student_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS curriculum_frameworks_enrollment_idx
    ON curriculum_frameworks (enrollment_id, status, created_at DESC)
    WHERE enrollment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS curriculum_modules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    framework_id UUID NOT NULL REFERENCES curriculum_frameworks(id) ON DELETE CASCADE,
    module_index INTEGER NOT NULL CHECK (module_index >= 1),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    target_cefr TEXT NOT NULL
        CHECK (target_cefr IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    learning_objectives_json JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(learning_objectives_json) = 'array'),
    topics_json JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(topics_json) = 'array'),
    status TEXT NOT NULL DEFAULT 'outlined'
        CHECK (status IN ('outlined', 'generating', 'pending_review', 'approved', 'completed')),
    synced_plan_id UUID NULL REFERENCES learning_plans(id),
    approved_by UUID NULL REFERENCES users(id),
    approved_at TIMESTAMPTZ NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (framework_id, module_index)
);

CREATE INDEX IF NOT EXISTS curriculum_modules_framework_idx
    ON curriculum_modules (framework_id, module_index ASC);

CREATE INDEX IF NOT EXISTS curriculum_modules_status_idx
    ON curriculum_modules (status, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS curriculum_modules_synced_plan_idx
    ON curriculum_modules (synced_plan_id)
    WHERE synced_plan_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS curriculum_lessons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id UUID NOT NULL REFERENCES curriculum_modules(id) ON DELETE CASCADE,
    lesson_index INTEGER NOT NULL CHECK (lesson_index >= 1),
    booked_lesson_id UUID NULL REFERENCES lessons(id),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    plan_json JSONB NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(plan_json) = 'object'),
    status TEXT NOT NULL DEFAULT 'outlined'
        CHECK (status IN ('outlined', 'pending_review', 'approved', 'delivered')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (module_id, lesson_index)
);

CREATE INDEX IF NOT EXISTS curriculum_lessons_module_idx
    ON curriculum_lessons (module_id, lesson_index ASC);

CREATE INDEX IF NOT EXISTS curriculum_lessons_booked_lesson_idx
    ON curriculum_lessons (booked_lesson_id)
    WHERE booked_lesson_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS learning_packages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES users(id),
    enrollment_id UUID NULL REFERENCES enrollments(id),
    framework_id UUID NOT NULL REFERENCES curriculum_frameworks(id) ON DELETE CASCADE,
    module_id UUID NULL REFERENCES curriculum_modules(id) ON DELETE CASCADE,
    lesson_id UUID NULL REFERENCES curriculum_lessons(id) ON DELETE SET NULL,
    stage TEXT NOT NULL
        CHECK (stage IN (
            'stage_1_roadmap',
            'stage_2_module',
            'stage_3_pre_lesson',
            'stage_4_remedial',
            'stage_5_module_eval',
            'stage_6_final_report'
        )),
    package_type TEXT NOT NULL
        CHECK (package_type IN (
            'syllabus',
            'lesson_plan',
            'reading',
            'audio_dialogue',
            'practice',
            'assessment',
            'competency_report'
        )),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    content_json JSONB NOT NULL
        CHECK (jsonb_typeof(content_json) = 'object'),
    provenance TEXT NOT NULL
        CHECK (provenance IN ('bank_only', 'hybrid', 'ai_only', 'deterministic_fallback')),
    validation_report_json JSONB NOT NULL
        CHECK (jsonb_typeof(validation_report_json) = 'object'),
    review_status TEXT NOT NULL DEFAULT 'pending_review'
        CHECK (review_status IN ('preview_only', 'pending_review', 'approved', 'rejected', 'auto_released')),
    reviewed_by UUID NULL REFERENCES users(id),
    review_note TEXT NULL,
    reviewed_at TIMESTAMPTZ NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS learning_packages_student_stage_idx
    ON learning_packages (student_id, stage, review_status, created_at DESC);

CREATE INDEX IF NOT EXISTS learning_packages_enrollment_review_idx
    ON learning_packages (enrollment_id, review_status, created_at DESC)
    WHERE enrollment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS learning_packages_framework_module_idx
    ON learning_packages (framework_id, module_id, stage);

CREATE TABLE IF NOT EXISTS learning_package_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    package_id UUID NOT NULL REFERENCES learning_packages(id) ON DELETE CASCADE,
    content_index_id UUID NULL,
    item_order INTEGER NOT NULL CHECK (item_order >= 0),
    item_kind TEXT NOT NULL CHECK (char_length(btrim(item_kind)) BETWEEN 1 AND 64),
    source_origin TEXT NOT NULL CHECK (source_origin IN ('retrieved', 'generated')),
    payload_json JSONB NOT NULL CHECK (jsonb_typeof(payload_json) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (package_id, item_order)
);

CREATE INDEX IF NOT EXISTS learning_package_items_package_idx
    ON learning_package_items (package_id, item_order ASC);

CREATE INDEX IF NOT EXISTS learning_package_items_content_idx
    ON learning_package_items (content_index_id)
    WHERE content_index_id IS NOT NULL;

GRANT SELECT ON
    curriculum_frameworks,
    curriculum_modules,
    curriculum_lessons,
    learning_packages,
    learning_package_items
TO app_reader;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    curriculum_frameworks,
    curriculum_modules,
    curriculum_lessons,
    learning_packages,
    learning_package_items
TO app_writer;
