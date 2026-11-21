-- Security hardening migration:
-- 1. SEC-008/SEC-015: Lease columns & retry bound on ai_practice_sessions for safe multi-instance workers.
-- 2. SEC-012: Database-level HTTPS scheme invariants for user/teacher-supplied URL columns.

ALTER TABLE ai_practice_sessions
    ADD COLUMN lease_token UUID,
    ADD COLUMN lease_until TIMESTAMPTZ,
    ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count BETWEEN 0 AND 2);

CREATE INDEX ai_practice_sessions_lease_idx
    ON ai_practice_sessions(status, lease_until, created_at)
    WHERE status = 'queued';

ALTER TABLE lessons
    ADD CONSTRAINT lessons_meeting_url_https_chk
    CHECK (meeting_url IS NULL OR meeting_url ~* '^https://');

ALTER TABLE submissions
    ADD CONSTRAINT submissions_answer_url_https_chk
    CHECK (answer_url IS NULL OR answer_url ~* '^https://');

ALTER TABLE submission_attempts
    ADD CONSTRAINT submission_attempts_answer_url_https_chk
    CHECK (answer_url IS NULL OR answer_url ~* '^https://');

ALTER TABLE admission_requests
    ADD CONSTRAINT admission_requests_profile_url_https_chk
    CHECK (profile_url IS NULL OR profile_url ~* '^https://');
