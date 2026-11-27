CREATE TABLE ai_practice_conversations (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    student_id UUID NOT NULL REFERENCES users(id),
    scenario_kind TEXT NOT NULL CHECK (scenario_kind IN ('weakness_focus', 'daily_life', 'workplace', 'ielts_speaking', 'free_talk')),
    topic_title TEXT NOT NULL CHECK (LENGTH(BTRIM(topic_title)) BETWEEN 1 AND 200),
    persona_name TEXT NOT NULL CHECK (LENGTH(BTRIM(persona_name)) BETWEEN 1 AND 120),
    difficulty_band TEXT NOT NULL CHECK (difficulty_band IN ('foundation', 'core', 'stretch')),
    target_phrases TEXT[] NOT NULL DEFAULT '{}',
    status TEXT NOT NULL CHECK (status IN ('active', 'completed', 'abandoned')),
    turn_count INTEGER NOT NULL DEFAULT 0 CHECK (turn_count BETWEEN 0 AND 25),
    summary_payload JSONB,
    provider_name TEXT NOT NULL CHECK (provider_name IN ('deterministic_fixture', 'openai_compatible', 'gemini_rest')),
    model_name TEXT NOT NULL CHECK (LENGTH(BTRIM(model_name)) BETWEEN 1 AND 120),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ
);

CREATE INDEX ai_practice_conversations_enrollment_idx
    ON ai_practice_conversations(enrollment_id, created_at DESC, id DESC);
CREATE INDEX ai_practice_conversations_student_daily_idx
    ON ai_practice_conversations(student_id, created_at DESC);

CREATE TABLE ai_practice_conversation_turns (
    id UUID PRIMARY KEY,
    conversation_id UUID NOT NULL REFERENCES ai_practice_conversations(id) ON DELETE CASCADE,
    turn_number INTEGER NOT NULL CHECK (turn_number BETWEEN 1 AND 25),
    speaker TEXT NOT NULL CHECK (speaker IN ('assistant', 'student')),
    content_text TEXT NOT NULL CHECK (LENGTH(BTRIM(content_text)) BETWEEN 1 AND 4000),
    input_modality TEXT CHECK (input_modality IN ('voice_audio', 'speech_recognition', 'typed')),
    micro_correction JSONB,
    vietnamese_hint TEXT,
    suggested_replies TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (conversation_id, turn_number)
);

CREATE INDEX ai_practice_conversation_turns_conv_idx
    ON ai_practice_conversation_turns(conversation_id, turn_number ASC);

GRANT SELECT ON ai_practice_conversations, ai_practice_conversation_turns TO app_reader;
GRANT INSERT, UPDATE ON ai_practice_conversations, ai_practice_conversation_turns TO app_writer;
