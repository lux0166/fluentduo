CREATE TABLE first_conversation_sessions (
    student_id UUID PRIMARY KEY REFERENCES users(id),
    admission_id UUID NOT NULL UNIQUE REFERENCES admission_requests(id),
    step TEXT NOT NULL DEFAULT 'goal'
        CHECK (step IN ('goal', 'scenario', 'time', 'portrait', 'proposal', 'completed')),
    offer_pending BOOLEAN NOT NULL DEFAULT TRUE,
    answers JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(answers) = 'object'),
    proposal JSONB CHECK (jsonb_typeof(proposal) = 'object'),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    invited_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMPTZ,
    first_proposed_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    CHECK ((step IN ('proposal', 'completed')) = (proposal IS NOT NULL)),
    CHECK ((step = 'completed') = (completed_at IS NOT NULL))
);

GRANT SELECT ON first_conversation_sessions TO app_reader;
GRANT SELECT, INSERT, UPDATE ON first_conversation_sessions TO app_writer;
