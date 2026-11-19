CREATE TABLE ai_practice_attempt_audio (
    attempt_id UUID PRIMARY KEY REFERENCES ai_practice_attempts(id) ON DELETE CASCADE,
    mime_type TEXT NOT NULL CHECK (mime_type IN ('audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/ogg')),
    audio_bytes BYTEA NOT NULL CHECK (OCTET_LENGTH(audio_bytes) BETWEEN 1 AND 20971520),
    duration_seconds INTEGER NOT NULL CHECK (duration_seconds BETWEEN 1 AND 180),
    audio_sha256 TEXT NOT NULL CHECK (audio_sha256 ~ '^[a-f0-9]{64}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE ai_practice_listening_audio (
    session_id UUID PRIMARY KEY REFERENCES ai_practice_sessions(id) ON DELETE CASCADE,
    mime_type TEXT NOT NULL CHECK (mime_type = 'audio/wav'),
    audio_bytes BYTEA NOT NULL CHECK (OCTET_LENGTH(audio_bytes) BETWEEN 44 AND 20971520),
    duration_seconds INTEGER NOT NULL CHECK (duration_seconds BETWEEN 1 AND 600),
    provider_name TEXT NOT NULL CHECK (provider_name IN ('deterministic_fixture', 'openai_compatible', 'gemini_rest')),
    model_name TEXT NOT NULL CHECK (LENGTH(BTRIM(model_name)) BETWEEN 1 AND 120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ai_practice_sessions
    ADD CONSTRAINT ai_practice_sessions_prompt_payload_size_chk
        CHECK (OCTET_LENGTH(prompt_payload::text) <= 262144);

ALTER TABLE ai_practice_attempts
    ADD CONSTRAINT ai_practice_attempts_transcript_len_chk
        CHECK (transcript_text IS NULL OR CHAR_LENGTH(transcript_text) <= 50000),
    ADD CONSTRAINT ai_practice_attempts_submission_size_chk
        CHECK (OCTET_LENGTH(submission_payload::text) <= 131072),
    ADD CONSTRAINT ai_practice_attempts_feedback_size_chk
        CHECK (ai_feedback_payload IS NULL OR OCTET_LENGTH(ai_feedback_payload::text) <= 262144);

GRANT SELECT ON ai_practice_attempt_audio, ai_practice_listening_audio TO app_reader;
GRANT INSERT, UPDATE, DELETE ON ai_practice_attempt_audio, ai_practice_listening_audio TO app_writer;
