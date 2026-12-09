-- Sprint 3: Progress Unification, Closed-Loop Telemetry, Async PCE Jobs,
-- Homework Signals, Content-Fit Calibration, and Rich Certificate Metadata.
-- Idempotent and safe on PostgreSQL 18.

-- 1. Track delivered timestamp on PCE curriculum_lessons when 1-on-1 lessons complete.
ALTER TABLE curriculum_lessons
    ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS curriculum_lessons_delivered_idx
    ON curriculum_lessons (module_id, status, delivered_at DESC)
    WHERE status = 'delivered';

-- 2. Track provenance of assessments (manual teacher vs auto-seeded placement baseline vs PCE sync).
ALTER TABLE assessments
    ADD COLUMN IF NOT EXISTS source_kind TEXT NOT NULL DEFAULT 'teacher_manual';

ALTER TABLE assessments
    DROP CONSTRAINT IF EXISTS assessments_source_kind_check,
    ADD CONSTRAINT assessments_source_kind_check
        CHECK (source_kind IN ('teacher_manual', 'placement_auto', 'pce_stage5_sync'));

CREATE INDEX IF NOT EXISTS assessments_enrollment_source_kind_idx
    ON assessments (enrollment_id, source_kind, assessed_at DESC);

-- 3. Extend FSRS review card source types to support homework error cards.
ALTER TABLE ai_practice_review_cards
    DROP CONSTRAINT IF EXISTS ai_practice_review_cards_source_type_check,
    ADD CONSTRAINT ai_practice_review_cards_source_type_check
        CHECK (
            source_type IN (
                'lesson_error',
                'lesson_takeaway',
                'ai_practice_error',
                'learner_saved',
                'teacher_pushed',
                'exam_error',
                'homework_error'
            )
        );

-- 4. Structured homework review mastery signals for Knowledge Graph & longitudinal progress.
CREATE TABLE IF NOT EXISTS homework_progress_signals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL UNIQUE REFERENCES submissions(id) ON DELETE CASCADE,
    assignment_id UUID NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    skill TEXT NULL CHECK (skill IS NULL OR skill IN ('listening', 'speaking', 'reading', 'writing')),
    score NUMERIC(6, 2) NOT NULL CHECK (score >= 0),
    max_score NUMERIC(6, 2) NOT NULL DEFAULT 100 CHECK (max_score > 0),
    score_pct NUMERIC(5, 2) NOT NULL CHECK (score_pct >= 0 AND score_pct <= 100),
    feedback_summary TEXT NOT NULL DEFAULT '',
    error_tags_json JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(error_tags_json) = 'array'),
    synced_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS homework_progress_signals_enrollment_idx
    ON homework_progress_signals (enrollment_id, synced_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS homework_progress_signals_student_idx
    ON homework_progress_signals (student_id, synced_at DESC);

-- 5. PCE difficulty calibration metadata + per-lesson content_fit signal history.
ALTER TABLE curriculum_frameworks
    ADD COLUMN IF NOT EXISTS difficulty_calibration_json JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS pce_content_fit_signals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    lesson_id UUID NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    framework_id UUID NULL REFERENCES curriculum_frameworks(id) ON DELETE SET NULL,
    content_fit SMALLINT NOT NULL CHECK (content_fit BETWEEN 1 AND 5),
    cefr_adjustment SMALLINT NOT NULL DEFAULT 0 CHECK (cefr_adjustment BETWEEN -1 AND 1),
    scaffolding_bias TEXT NOT NULL DEFAULT 'moderate'
        CHECK (scaffolding_bias IN ('high', 'moderate', 'light')),
    pace_signal TEXT NOT NULL DEFAULT 'balanced'
        CHECK (pace_signal IN ('ease_off', 'balanced', 'ready_to_stretch')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (enrollment_id, lesson_id)
);

CREATE INDEX IF NOT EXISTS pce_content_fit_signals_enrollment_idx
    ON pce_content_fit_signals (enrollment_id, updated_at DESC);

-- 6. Non-blocking async PCE Stage 2/3/4 background generation job tracking.
CREATE TABLE IF NOT EXISTS pce_generation_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stage TEXT NOT NULL
        CHECK (stage IN ('stage_2_module', 'stage_3_pre_lesson', 'stage_4_remedial')),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    lesson_id UUID NULL REFERENCES lessons(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'generating'
        CHECK (status IN ('generating', 'ready', 'failed')),
    result_package_id UUID NULL REFERENCES learning_packages(id) ON DELETE SET NULL,
    result_module_id UUID NULL REFERENCES curriculum_modules(id) ON DELETE SET NULL,
    error_message TEXT NULL,
    attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS pce_generation_jobs_enrollment_stage_idx
    ON pce_generation_jobs (enrollment_id, stage, updated_at DESC);

CREATE INDEX IF NOT EXISTS pce_generation_jobs_lesson_stage_idx
    ON pce_generation_jobs (lesson_id, stage, updated_at DESC)
    WHERE lesson_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS pce_generation_jobs_status_idx
    ON pce_generation_jobs (status, updated_at DESC);

-- 7. Rich certificate metadata snapshot (4-skill breakdown, study hours, completion path).
ALTER TABLE course_certificates
    ADD COLUMN IF NOT EXISTS metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 8. Role grants for application runtime roles.
GRANT SELECT ON
    homework_progress_signals,
    pce_content_fit_signals,
    pce_generation_jobs
TO app_reader;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    homework_progress_signals,
    pce_content_fit_signals,
    pce_generation_jobs
TO app_writer;
