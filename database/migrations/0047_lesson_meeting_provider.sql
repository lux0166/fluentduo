ALTER TABLE lessons
    ADD COLUMN meeting_provider_event_id TEXT
        CHECK (
            meeting_provider_event_id IS NULL
            OR length(btrim(meeting_provider_event_id)) BETWEEN 1 AND 255
        );
