CREATE TABLE teacher_availabilities (
    id UUID PRIMARY KEY,
    teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    CHECK (ends_at > starts_at),
    UNIQUE (id, teacher_id),
    EXCLUDE USING GIST (
        teacher_id WITH =,
        TSTZRANGE(starts_at, ends_at, '[)') WITH &&
    )
);

CREATE TABLE lessons (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL,
    student_id UUID NOT NULL,
    teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    availability_id UUID NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'completed', 'no_show', 'cancelled')),
    meeting_url TEXT,
    cancellation_policy TEXT CHECK (cancellation_policy IN ('refundable', 'late')),
    cancellation_reason TEXT,
    cancelled_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (enrollment_id, student_id) REFERENCES enrollments(id, student_id),
    FOREIGN KEY (availability_id, teacher_id) REFERENCES teacher_availabilities(id, teacher_id),
    CHECK (ends_at = starts_at + INTERVAL '60 minutes'),
    CHECK (
        (status = 'cancelled' AND cancelled_at IS NOT NULL
            AND cancellation_policy IS NOT NULL AND cancellation_reason IS NOT NULL)
        OR
        (status <> 'cancelled' AND cancelled_at IS NULL
            AND cancellation_policy IS NULL AND cancellation_reason IS NULL)
    ),
    CHECK (
        (status IN ('completed', 'no_show') AND ended_at IS NOT NULL)
        OR (status NOT IN ('completed', 'no_show') AND ended_at IS NULL)
    ),
    UNIQUE (id, enrollment_id),
    UNIQUE (id, teacher_id),
    EXCLUDE USING GIST (
        teacher_id WITH =,
        TSTZRANGE(starts_at, ends_at, '[)') WITH &&
    ) WHERE (status IN ('scheduled', 'completed', 'no_show')),
    EXCLUDE USING GIST (
        student_id WITH =,
        TSTZRANGE(starts_at, ends_at, '[)') WITH &&
    ) WHERE (status IN ('scheduled', 'completed', 'no_show'))
);
CREATE INDEX lessons_enrollment_time_idx ON lessons(enrollment_id, starts_at, id);
CREATE INDEX lessons_teacher_time_idx ON lessons(teacher_id, starts_at, id);
CREATE INDEX lessons_student_time_idx ON lessons(student_id, starts_at, id);

CREATE TABLE notifications (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id),
    lesson_id UUID REFERENCES lessons(id),
    dedupe_key TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'delivered', 'read', 'cancelled')),
    delivered_at TIMESTAMPTZ,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (status <> 'read' OR read_at IS NOT NULL)
);
CREATE INDEX notifications_pending_idx ON notifications(due_at, id) WHERE status = 'pending';
CREATE INDEX notifications_user_idx ON notifications(user_id, created_at, id);

CREATE TABLE lesson_notes (
    lesson_id UUID PRIMARY KEY,
    teacher_id UUID NOT NULL,
    summary TEXT NOT NULL,
    strengths TEXT NOT NULL DEFAULT '',
    improvements TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (lesson_id, teacher_id) REFERENCES lessons(id, teacher_id)
);

GRANT SELECT ON teacher_availabilities, lessons, notifications, lesson_notes TO app_reader;
GRANT INSERT, UPDATE ON teacher_availabilities, lessons, notifications, lesson_notes TO app_writer;
GRANT DELETE ON teacher_availabilities TO app_writer;
