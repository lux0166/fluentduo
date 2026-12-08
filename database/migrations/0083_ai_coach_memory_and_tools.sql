-- Phase 3: Alex 2.0 multi-turn coach threads, messages, entity context, and tool results.

CREATE TABLE IF NOT EXISTS ai_coach_threads (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id),
    title TEXT NOT NULL DEFAULT 'Hội thoại với Alex',
    route_context TEXT NOT NULL DEFAULT 'other',
    entity_type TEXT NULL
        CHECK (
            entity_type IS NULL OR entity_type IN (
                'exam_attempt',
                'exam_paper',
                'assignment',
                'lesson',
                'review_card',
                'roadmap_module'
            )
        ),
    entity_id UUID NULL,
    message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS ai_coach_threads_owner_idx
    ON ai_coach_threads (enrollment_id, student_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS ai_coach_messages (
    id UUID PRIMARY KEY,
    thread_id UUID NOT NULL REFERENCES ai_coach_threads(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    thought_summary TEXT NULL,
    action_card JSONB NULL,
    tool_calls JSONB NULL,
    tool_results JSONB NULL,
    provider_name TEXT NULL,
    model_name TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS ai_coach_messages_thread_idx
    ON ai_coach_messages (thread_id, created_at ASC, id ASC);

GRANT SELECT ON ai_coach_threads, ai_coach_messages TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_coach_threads, ai_coach_messages TO app_writer;
