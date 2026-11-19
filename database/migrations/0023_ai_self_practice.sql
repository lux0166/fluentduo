CREATE TABLE ai_practice_sessions (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    student_id UUID NOT NULL REFERENCES users(id),
    skill TEXT NOT NULL CHECK (skill IN ('listening', 'speaking', 'reading', 'writing')),
    mode TEXT NOT NULL CHECK (mode IN ('diagnostic_warmup', 'error_drill', 'skill_practice', 'goal_rehearsal')),
    rubric_version TEXT NOT NULL REFERENCES rubric_definitions(version),
    topic_title TEXT NOT NULL CHECK (LENGTH(BTRIM(topic_title)) BETWEEN 1 AND 200),
    focus_goal_id UUID REFERENCES learning_plan_items(id),
    source_lesson_error_id UUID REFERENCES lesson_error_items(id) ON DELETE SET NULL,
    source_takeaway_id UUID REFERENCES lesson_takeaways(id) ON DELETE SET NULL,
    difficulty_band TEXT NOT NULL CHECK (difficulty_band IN ('foundation', 'core', 'stretch')),
    prompt_payload JSONB NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued', 'ready', 'in_progress', 'completed', 'failed', 'expired')),
    provider_name TEXT NOT NULL CHECK (provider_name IN ('deterministic_fixture', 'openai_compatible', 'gemini_rest')),
    model_name TEXT NOT NULL CHECK (LENGTH(BTRIM(model_name)) BETWEEN 1 AND 120),
    prompt_version TEXT NOT NULL CHECK (LENGTH(BTRIM(prompt_version)) BETWEEN 1 AND 64),
    source_context_hash TEXT NOT NULL CHECK (LENGTH(BTRIM(source_context_hash)) BETWEEN 1 AND 128),
    error_code TEXT,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ
);

CREATE INDEX ai_practice_sessions_enrollment_idx
    ON ai_practice_sessions(enrollment_id, created_at DESC, id DESC);
CREATE INDEX ai_practice_sessions_student_skill_status_idx
    ON ai_practice_sessions(student_id, skill, status);
CREATE INDEX ai_practice_sessions_student_daily_idx
    ON ai_practice_sessions(student_id, created_at DESC);
CREATE INDEX ai_practice_sessions_queued_idx
    ON ai_practice_sessions(created_at ASC, id ASC)
    WHERE status = 'queued';

CREATE TABLE ai_practice_attempts (
    id UUID PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES ai_practice_sessions(id),
    attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 3),
    submission_payload JSONB NOT NULL,
    transcript_text TEXT,
    ai_feedback_payload JSONB,
    rubric_version TEXT REFERENCES rubric_definitions(version),
    criteria_evaluated TEXT[],
    criteria_omitted TEXT[],
    overall_band_estimate NUMERIC(5, 2),
    grading_mode TEXT NOT NULL CHECK (grading_mode IN ('deterministic', 'ai_rubric', 'ai_partial_rubric', 'failed')),
    status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
    provider_name TEXT,
    model_name TEXT,
    error_code TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ,
    UNIQUE (session_id, attempt_number)
);

CREATE INDEX ai_practice_attempts_session_idx
    ON ai_practice_attempts(session_id, attempt_number ASC);
CREATE INDEX ai_practice_attempts_pending_idx
    ON ai_practice_attempts(status, created_at ASC, id ASC)
    WHERE status IN ('queued', 'running');

CREATE TABLE ai_practice_review_cards (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    student_id UUID NOT NULL REFERENCES users(id),
    source_type TEXT NOT NULL CHECK (source_type IN ('lesson_error', 'lesson_takeaway', 'ai_practice_error')),
    source_id UUID NOT NULL,
    skill TEXT NOT NULL CHECK (skill IN ('listening', 'speaking', 'reading', 'writing')),
    category TEXT NOT NULL CHECK (category IN ('pronunciation', 'grammar', 'vocabulary', 'fluency', 'comprehension', 'coherence')),
    prompt_front TEXT NOT NULL CHECK (LENGTH(BTRIM(prompt_front)) BETWEEN 1 AND 500),
    answer_back TEXT NOT NULL CHECK (LENGTH(BTRIM(answer_back)) BETWEEN 1 AND 1000),
    example_sentence TEXT,
    leitner_box INTEGER NOT NULL DEFAULT 1 CHECK (leitner_box BETWEEN 1 AND 5),
    due_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_reviewed_at TIMESTAMPTZ,
    repetitions INTEGER NOT NULL DEFAULT 0 CHECK (repetitions >= 0),
    lapses INTEGER NOT NULL DEFAULT 0 CHECK (lapses >= 0),
    status TEXT NOT NULL CHECK (status IN ('active', 'mastered', 'archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (enrollment_id, source_type, source_id)
);

CREATE INDEX ai_practice_review_cards_due_idx
    ON ai_practice_review_cards(enrollment_id, status, due_at);

GRANT SELECT ON ai_practice_sessions, ai_practice_attempts, ai_practice_review_cards TO app_reader;
GRANT INSERT, UPDATE ON ai_practice_sessions, ai_practice_attempts, ai_practice_review_cards TO app_writer;
