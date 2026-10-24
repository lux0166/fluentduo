CREATE TABLE student_profiles (
    user_id UUID PRIMARY KEY REFERENCES users(id),
    contact TEXT,
    target_description TEXT NOT NULL DEFAULT '',
    timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE TABLE teacher_profiles (
    user_id UUID PRIMARY KEY REFERENCES users(id),
    bio TEXT NOT NULL DEFAULT '',
    timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh'
);

CREATE TABLE courses (
    id UUID PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    package_units INTEGER NOT NULL CHECK (package_units > 0),
    price_vnd BIGINT NOT NULL CHECK (price_vnd >= 0),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE enrollments (
    id UUID PRIMARY KEY,
    student_id UUID NOT NULL REFERENCES student_profiles(user_id),
    mentor_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    course_id UUID NOT NULL REFERENCES courses(id),
    course_title_snapshot TEXT NOT NULL,
    package_units_snapshot INTEGER NOT NULL CHECK (package_units_snapshot > 0),
    agreed_price_vnd BIGINT NOT NULL CHECK (agreed_price_vnd >= 0),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'paused', 'closed')),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (id, student_id)
);
CREATE INDEX enrollments_student_idx ON enrollments(student_id, status);
CREATE INDEX enrollments_mentor_idx ON enrollments(mentor_id, status);

GRANT SELECT ON student_profiles, teacher_profiles, courses, enrollments TO app_reader;
GRANT INSERT, UPDATE ON student_profiles, teacher_profiles, courses, enrollments TO app_writer;
