CREATE TABLE enrollment_requests (
    id UUID PRIMARY KEY,
    student_id UUID NOT NULL REFERENCES student_profiles(user_id),
    course_id UUID NOT NULL REFERENCES courses(id),
    mentor_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'needs_change', 'approved')),
    enrollment_id UUID UNIQUE REFERENCES enrollments(id),
    reason TEXT,
    reviewed_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (student_id <> mentor_id),
    CHECK ((status = 'approved') = (enrollment_id IS NOT NULL)),
    CHECK ((status = 'approved') = (approved_at IS NOT NULL)),
    CHECK ((status = 'needs_change') = (reason IS NOT NULL)),
    CHECK ((status <> 'pending') = (reviewed_by IS NOT NULL))
);

CREATE UNIQUE INDEX enrollment_requests_open_student_idx ON enrollment_requests(student_id)
    WHERE status IN ('pending', 'needs_change');
CREATE INDEX enrollment_requests_review_idx ON enrollment_requests(created_at DESC, id DESC)
    WHERE status = 'pending';
CREATE INDEX enrollment_requests_student_idx ON enrollment_requests(student_id, created_at DESC, id DESC);

GRANT SELECT ON enrollment_requests TO app_reader;
GRANT SELECT, INSERT, UPDATE ON enrollment_requests TO app_writer;
