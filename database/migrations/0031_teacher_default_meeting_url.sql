ALTER TABLE teacher_profiles
    ADD COLUMN default_meeting_url TEXT
        CHECK (default_meeting_url IS NULL OR default_meeting_url ~* '^https://'),
    ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0);
