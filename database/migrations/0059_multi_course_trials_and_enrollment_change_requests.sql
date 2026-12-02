-- Multi-course self-enrollment, trial lesson requests, and student enrollment change requests.

ALTER TABLE enrollment_requests
    ADD COLUMN IF NOT EXISTS request_kind TEXT NOT NULL DEFAULT 'standard'
    CHECK (request_kind IN ('trial', 'standard', 'upgrade'));

DROP INDEX IF EXISTS enrollment_requests_open_student_idx;

CREATE UNIQUE INDEX IF NOT EXISTS enrollment_requests_open_student_course_idx
    ON enrollment_requests (student_id, course_id)
    WHERE status IN ('pending', 'needs_change');

CREATE UNIQUE INDEX IF NOT EXISTS enrollment_requests_one_trial_per_student_idx
    ON enrollment_requests (student_id)
    WHERE request_kind = 'trial' AND status <> 'withdrawn';

CREATE TABLE IF NOT EXISTS enrollment_change_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('change_mentor', 'pause', 'resume')),
    requested_mentor_id UUID NULL REFERENCES users(id),
    pause_until DATE NULL,
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 1000 AND char_length(reason) <= 1000),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
    admin_note TEXT NULL CHECK (admin_note IS NULL OR char_length(admin_note) <= 1000),
    reviewed_by UUID NULL REFERENCES users(id),
    reviewed_at TIMESTAMPTZ NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((kind = 'change_mentor') = (requested_mentor_id IS NOT NULL)),
    CHECK (kind = 'pause' OR pause_until IS NULL),
    CHECK (requested_mentor_id IS NULL OR requested_mentor_id <> student_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS enrollment_change_requests_pending_idx
    ON enrollment_change_requests (enrollment_id, kind)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS enrollment_change_requests_enrollment_idx
    ON enrollment_change_requests (enrollment_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS enrollment_change_requests_admin_idx
    ON enrollment_change_requests (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS enrollment_change_requests_student_idx
    ON enrollment_change_requests (student_id, created_at DESC, id DESC);

GRANT SELECT ON enrollment_change_requests TO app_reader;
GRANT SELECT, INSERT, UPDATE ON enrollment_change_requests TO app_writer;
