-- PCE Release 2 (Stages 3–4 Lesson Loop): Per-enrollment remedial auto-release flag,
-- direct booked_lesson_id & synced_assignment_id links on learning_packages, optimistic version guard,
-- and partial indexes for pre-lesson/remedial lookup and Teacher HITL review queue.

ALTER TABLE enrollments
    ADD COLUMN IF NOT EXISTS auto_release_remedial BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE learning_packages
    ADD COLUMN IF NOT EXISTS booked_lesson_id UUID NULL REFERENCES lessons(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    ADD COLUMN IF NOT EXISTS synced_assignment_id UUID NULL REFERENCES assignments(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_learning_packages_booked_lesson_stage
    ON learning_packages (booked_lesson_id, stage, created_at DESC)
    WHERE booked_lesson_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_learning_packages_enrollment_review
    ON learning_packages (enrollment_id, review_status, created_at DESC)
    WHERE enrollment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_learning_packages_synced_assignment
    ON learning_packages (synced_assignment_id)
    WHERE synced_assignment_id IS NOT NULL;
