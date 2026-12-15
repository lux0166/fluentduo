-- Sprint 4 & Sprint 5: Deep Learning Loop & Skill Studios.
-- Additive, idempotent migration safe on PostgreSQL 18.
-- Covers custom vocab decks, AI conversation speed/role/share upgrades,
-- student study cadence & conditional evening reminders, practical phrase studio,
-- and 4-mode video listening & shadowing drills.

-- 1. Custom Vocab Decks on spaced review cards.
ALTER TABLE ai_practice_review_cards
    ADD COLUMN IF NOT EXISTS deck_name TEXT NULL;

ALTER TABLE ai_practice_review_cards
    DROP CONSTRAINT IF EXISTS ai_practice_review_cards_deck_name_check,
    ADD CONSTRAINT ai_practice_review_cards_deck_name_check
        CHECK (deck_name IS NULL OR LENGTH(BTRIM(deck_name)) BETWEEN 1 AND 80);

CREATE INDEX IF NOT EXISTS ai_practice_review_cards_deck_idx
    ON ai_practice_review_cards (enrollment_id, student_id, deck_name)
    WHERE deck_name IS NOT NULL;

-- 2. AI Conversation upgrades (CEFR speaking speed, custom roleplay description, teacher share).
ALTER TABLE ai_practice_conversations
    ADD COLUMN IF NOT EXISTS cefr_speed TEXT NULL,
    ADD COLUMN IF NOT EXISTS role_description TEXT NULL,
    ADD COLUMN IF NOT EXISTS shared_with_teacher_at TIMESTAMPTZ NULL;

ALTER TABLE ai_practice_conversations
    DROP CONSTRAINT IF EXISTS ai_practice_conversations_cefr_speed_check,
    ADD CONSTRAINT ai_practice_conversations_cefr_speed_check
        CHECK (cefr_speed IS NULL OR cefr_speed IN ('A2', 'B1', 'B2', 'C1')),
    DROP CONSTRAINT IF EXISTS ai_practice_conversations_role_description_check,
    ADD CONSTRAINT ai_practice_conversations_role_description_check
        CHECK (role_description IS NULL OR LENGTH(role_description) <= 240);

CREATE INDEX IF NOT EXISTS ai_practice_conversations_shared_idx
    ON ai_practice_conversations (enrollment_id, shared_with_teacher_at DESC)
    WHERE shared_with_teacher_at IS NOT NULL;

-- 3. Student study cadence preferences & conditional 19:00 VN evening study reminder tracking.
ALTER TABLE student_profiles
    ADD COLUMN IF NOT EXISTS daily_study_minutes INTEGER NOT NULL DEFAULT 30,
    ADD COLUMN IF NOT EXISTS study_purposes TEXT[] NOT NULL DEFAULT '{}'::text[],
    ADD COLUMN IF NOT EXISTS evening_reminder_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS last_evening_reminder_date DATE NULL;

ALTER TABLE student_profiles
    DROP CONSTRAINT IF EXISTS student_profiles_daily_study_minutes_check,
    ADD CONSTRAINT student_profiles_daily_study_minutes_check
        CHECK (daily_study_minutes IN (15, 30, 45, 60, 90, 120)),
    DROP CONSTRAINT IF EXISTS student_profiles_study_purposes_check,
    ADD CONSTRAINT student_profiles_study_purposes_check
        CHECK (CARDINALITY(study_purposes) <= 10);

CREATE INDEX IF NOT EXISTS student_profiles_evening_reminder_idx
    ON student_profiles (evening_reminder_enabled, last_evening_reminder_date)
    WHERE evening_reminder_enabled = true;

-- 4. Practical Phrase Modules 4-step studio progress & teacher assignments.
CREATE TABLE IF NOT EXISTS ai_phrase_practice_progress (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    module_key TEXT NOT NULL CHECK (LENGTH(BTRIM(module_key)) BETWEEN 1 AND 80),
    completed_steps SMALLINT[] NOT NULL DEFAULT '{}'::smallint[],
    practice_score_pct SMALLINT NULL
        CHECK (practice_score_pct IS NULL OR practice_score_pct BETWEEN 0 AND 100),
    learner_sentences_json JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(learner_sentences_json) = 'array'),
    assigned_by_teacher_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NULL,
    assigned_note TEXT NULL CHECK (assigned_note IS NULL OR LENGTH(assigned_note) <= 500),
    completed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (enrollment_id, module_key)
);

CREATE INDEX IF NOT EXISTS ai_phrase_practice_progress_enrollment_idx
    ON ai_phrase_practice_progress (enrollment_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS ai_phrase_practice_progress_student_idx
    ON ai_phrase_practice_progress (student_id, updated_at DESC);

-- 5. Video 4-mode listening & shadowing progress per enrollment, video clip, and mode.
CREATE TABLE IF NOT EXISTS ai_video_shadowing_progress (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    video_key TEXT NOT NULL CHECK (LENGTH(BTRIM(video_key)) BETWEEN 1 AND 120),
    mode TEXT NOT NULL
        CHECK (mode IN ('dictation', 'shadowing', 'sentence_builder', 'comprehension')),
    completed_segments INTEGER NOT NULL DEFAULT 0 CHECK (completed_segments >= 0),
    total_segments INTEGER NOT NULL DEFAULT 1 CHECK (total_segments >= 1),
    best_score_pct SMALLINT NULL
        CHECK (best_score_pct IS NULL OR best_score_pct BETWEEN 0 AND 100),
    last_segment_index INTEGER NOT NULL DEFAULT 0 CHECK (last_segment_index >= 0),
    attempts_count INTEGER NOT NULL DEFAULT 1 CHECK (attempts_count >= 0),
    completed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (enrollment_id, video_key, mode)
);

CREATE INDEX IF NOT EXISTS ai_video_shadowing_progress_enrollment_idx
    ON ai_video_shadowing_progress (enrollment_id, video_key);

CREATE INDEX IF NOT EXISTS ai_video_shadowing_progress_student_idx
    ON ai_video_shadowing_progress (student_id, updated_at DESC);

-- 6. Teacher-assigned short video clips with time-synced EN/VI transcripts per enrollment/lesson.
CREATE TABLE IF NOT EXISTS lesson_video_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    lesson_id UUID NULL REFERENCES lessons(id) ON DELETE SET NULL,
    assigned_by_teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    video_key TEXT NOT NULL CHECK (LENGTH(BTRIM(video_key)) BETWEEN 1 AND 120),
    title TEXT NOT NULL CHECK (LENGTH(BTRIM(title)) BETWEEN 1 AND 200),
    cefr_level TEXT NOT NULL CHECK (cefr_level IN ('A2', 'B1', 'B2', 'C1')),
    topic TEXT NOT NULL DEFAULT '' CHECK (LENGTH(topic) <= 120),
    duration_seconds INTEGER NOT NULL DEFAULT 90 CHECK (duration_seconds BETWEEN 10 AND 1800),
    source_url TEXT NULL CHECK (source_url IS NULL OR LENGTH(source_url) <= 2048),
    teacher_note TEXT NULL CHECK (teacher_note IS NULL OR LENGTH(teacher_note) <= 500),
    segments_json JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(segments_json) = 'array'),
    questions_json JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(questions_json) = 'array'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (enrollment_id, video_key)
);

CREATE INDEX IF NOT EXISTS lesson_video_assignments_enrollment_idx
    ON lesson_video_assignments (enrollment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS lesson_video_assignments_lesson_idx
    ON lesson_video_assignments (lesson_id)
    WHERE lesson_id IS NOT NULL;

-- 7. Role grants for application runtime roles.
GRANT SELECT ON
    ai_phrase_practice_progress,
    ai_video_shadowing_progress,
    lesson_video_assignments
TO app_reader;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    ai_phrase_practice_progress,
    ai_video_shadowing_progress,
    lesson_video_assignments
TO app_writer;
