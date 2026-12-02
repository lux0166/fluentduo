-- F13: Embedded 1-1 WebRTC classroom sessions, automatic attendance participant events, and recordings.

CREATE TABLE IF NOT EXISTS lesson_classroom_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id UUID NOT NULL UNIQUE REFERENCES lessons(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('livekit', 'daily')),
    room_name TEXT NOT NULL UNIQUE CHECK (char_length(btrim(room_name)) BETWEEN 1 AND 200),
    recording_status TEXT NOT NULL DEFAULT 'none'
        CHECK (recording_status IN ('none', 'recording', 'processing', 'ready', 'failed')),
    recording_r2_key TEXT NULL CHECK (recording_r2_key IS NULL OR char_length(btrim(recording_r2_key)) BETWEEN 1 AND 512),
    duration_seconds INTEGER NULL CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS lesson_participant_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id UUID NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('student', 'teacher')),
    event_type TEXT NOT NULL CHECK (event_type IN ('joined', 'left')),
    occurred_at TIMESTAMPTZ NOT NULL,
    external_event_id TEXT NULL CHECK (external_event_id IS NULL OR char_length(btrim(external_event_id)) BETWEEN 1 AND 255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS lesson_participant_events_lesson_occurred_idx
    ON lesson_participant_events (lesson_id, occurred_at ASC, id ASC);

CREATE UNIQUE INDEX IF NOT EXISTS lesson_participant_events_external_event_idx
    ON lesson_participant_events (external_event_id)
    WHERE external_event_id IS NOT NULL;

GRANT SELECT ON lesson_classroom_sessions, lesson_participant_events TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON lesson_classroom_sessions, lesson_participant_events TO app_writer;
