CREATE TABLE admission_requests (
    id UUID PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('student', 'tutor')),
    display_name TEXT NOT NULL CHECK (LENGTH(display_name) BETWEEN 1 AND 120),
    email TEXT NOT NULL CHECK (email = LOWER(BTRIM(email)) AND LENGTH(email) <= 254),
    motivation TEXT NOT NULL CHECK (LENGTH(motivation) BETWEEN 1 AND 2000),
    availability TEXT NOT NULL CHECK (LENGTH(availability) BETWEEN 1 AND 500),
    specialties TEXT,
    experience_years INTEGER CHECK (experience_years BETWEEN 0 AND 60),
    profile_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'needs_information', 'accepted', 'rejected')),
    review_note TEXT,
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMPTZ,
    user_id UUID REFERENCES users(id),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    request_key UUID NOT NULL UNIQUE,
    request_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((kind = 'student' AND specialties IS NULL AND experience_years IS NULL AND profile_url IS NULL)
        OR (kind = 'tutor' AND specialties IS NOT NULL AND experience_years IS NOT NULL)),
    CHECK ((status = 'accepted') = (user_id IS NOT NULL))
);
CREATE INDEX admission_queue_idx ON admission_requests(status, created_at DESC, id DESC);
GRANT SELECT ON admission_requests TO app_reader;
GRANT SELECT, INSERT, UPDATE ON admission_requests TO app_writer;
