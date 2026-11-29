ALTER TABLE first_conversation_sessions
    DROP CONSTRAINT first_conversation_sessions_step_check,
    ADD CONSTRAINT first_conversation_sessions_step_check
        CHECK (step IN ('goal', 'scenario', 'time', 'deadline', 'barrier', 'portrait', 'proposal', 'completed'));
