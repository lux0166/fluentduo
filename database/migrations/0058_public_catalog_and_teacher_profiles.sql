-- Public course & teacher catalog, teacher self-profile fields, and admin profile approval queue.

ALTER TABLE teacher_profiles
    ADD COLUMN IF NOT EXISTS avatar_r2_key TEXT,
    ADD COLUMN IF NOT EXISTS intro_video_url TEXT
        CHECK (intro_video_url IS NULL OR intro_video_url ~* '^https://'),
    ADD COLUMN IF NOT EXISTS languages JSONB NOT NULL DEFAULT '["vi","en"]'::jsonb,
    ADD COLUMN IF NOT EXISTS certifications JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS headline TEXT,
    ADD COLUMN IF NOT EXISTS is_listed_publicly BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS pending_profile_json JSONB,
    ADD COLUMN IF NOT EXISTS profile_review_status TEXT NOT NULL DEFAULT 'approved'
        CHECK (profile_review_status IN ('approved', 'pending_review', 'rejected')),
    ADD COLUMN IF NOT EXISTS profile_review_note TEXT,
    ADD COLUMN IF NOT EXISTS avg_rating NUMERIC(3, 2)
        CHECK (avg_rating IS NULL OR (avg_rating >= 0 AND avg_rating <= 5)),
    ADD COLUMN IF NOT EXISTS review_count INTEGER NOT NULL DEFAULT 0
        CHECK (review_count >= 0);

ALTER TABLE courses
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS syllabus_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS cefr_from TEXT
        CHECK (cefr_from IS NULL OR cefr_from IN ('Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    ADD COLUMN IF NOT EXISTS cefr_to TEXT
        CHECK (cefr_to IS NULL OR cefr_to IN ('Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    ADD COLUMN IF NOT EXISTS lesson_duration_minutes INTEGER NOT NULL DEFAULT 60
        CHECK (lesson_duration_minutes IN (25, 30, 45, 50, 60, 90)),
    ADD COLUMN IF NOT EXISTS credit_validity_days INTEGER NULL
        CHECK (credit_validity_days IS NULL OR credit_validity_days > 0),
    ADD COLUMN IF NOT EXISTS is_trial_eligible BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS cover_image_url TEXT
        CHECK (cover_image_url IS NULL OR cover_image_url ~* '^https://');

CREATE INDEX IF NOT EXISTS courses_public_active_idx
    ON courses (created_at DESC, id DESC)
    WHERE active = TRUE AND is_public = TRUE;

CREATE INDEX IF NOT EXISTS teacher_profiles_public_listed_idx
    ON teacher_profiles (user_id)
    WHERE is_listed_publicly = TRUE;
