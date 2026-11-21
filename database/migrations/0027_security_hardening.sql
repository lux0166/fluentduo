-- Security hardening migration:
-- 1. SEC-012: Pre-flight check + database-level HTTPS scheme invariants for URL columns.
-- 2. SEC-008/SEC-015: Lease columns & retry bound on ai_practice_sessions for safe multi-instance workers.

-- Pre-flight policy (applied uniformly to all four URL columns):
-- Run BEFORE any DDL so violations abort without acquiring ACCESS EXCLUSIVE table locks,
-- rather than silently mutating historical records or triggering submission snapshot side effects.
DO $$
DECLARE
    bad_lessons BIGINT;
    bad_submissions BIGINT;
    bad_submission_attempts BIGINT;
    bad_admission_requests BIGINT;
BEGIN
    SELECT count(*) INTO bad_lessons
      FROM lessons
     WHERE meeting_url IS NOT NULL AND meeting_url !~* '^https://';

    SELECT count(*) INTO bad_submissions
      FROM submissions
     WHERE answer_url IS NOT NULL AND answer_url !~* '^https://';

    SELECT count(*) INTO bad_submission_attempts
      FROM submission_attempts
     WHERE answer_url IS NOT NULL AND answer_url !~* '^https://';

    SELECT count(*) INTO bad_admission_requests
      FROM admission_requests
     WHERE profile_url IS NOT NULL AND profile_url !~* '^https://';

    IF bad_lessons > 0
       OR bad_submissions > 0
       OR bad_submission_attempts > 0
       OR bad_admission_requests > 0 THEN
        RAISE EXCEPTION
            'Migration 0027 blocked by non-HTTPS URL rows (lessons.meeting_url=%, submissions.answer_url=%, submission_attempts.answer_url=%, admission_requests.profile_url=%). Remediate violating rows before re-running.',
            bad_lessons,
            bad_submissions,
            bad_submission_attempts,
            bad_admission_requests
            USING ERRCODE = '23514';
    END IF;
END
$$;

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
