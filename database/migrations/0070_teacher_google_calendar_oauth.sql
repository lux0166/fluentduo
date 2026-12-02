-- F14: Two-way per-teacher Google Calendar OAuth connections and external busy blocks.

CREATE TABLE IF NOT EXISTS teacher_calendar_connections (
    teacher_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'google' CHECK (provider IN ('google')),
    calendar_email TEXT NULL CHECK (calendar_email IS NULL OR char_length(btrim(calendar_email)) BETWEEN 3 AND 254),
    calendar_id TEXT NOT NULL DEFAULT 'primary' CHECK (char_length(btrim(calendar_id)) BETWEEN 1 AND 255),
    encrypted_refresh_token TEXT NOT NULL CHECK (char_length(btrim(encrypted_refresh_token)) >= 1),
    sync_two_way BOOLEAN NOT NULL DEFAULT TRUE,
    last_synced_at TIMESTAMPTZ NULL,
    sync_error_code TEXT NULL CHECK (sync_error_code IS NULL OR char_length(btrim(sync_error_code)) BETWEEN 1 AND 120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS teacher_external_busy_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    external_event_id TEXT NOT NULL CHECK (char_length(btrim(external_event_id)) BETWEEN 1 AND 255),
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (ends_at > starts_at),
    UNIQUE (teacher_id, external_event_id)
);

CREATE INDEX IF NOT EXISTS teacher_external_busy_blocks_teacher_time_idx
    ON teacher_external_busy_blocks (teacher_id, starts_at, ends_at);

GRANT SELECT ON teacher_calendar_connections, teacher_external_busy_blocks TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON teacher_calendar_connections, teacher_external_busy_blocks TO app_writer;
