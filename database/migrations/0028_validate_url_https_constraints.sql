-- Security hardening migration (phase 2 - online constraint validation):
-- 1. Uniform pre-flight diagnostic across all four URL columns under ACCESS SHARE:
--    aborts with per-table violation counts rather than silently mutating historical rows
--    or triggering submission snapshot side effects.
-- 2. Validate the NOT VALID HTTPS CHECK constraints added in 0027_security_hardening.sql.
--    ALTER TABLE ... VALIDATE CONSTRAINT acquires only SHARE UPDATE EXCLUSIVE, allowing
--    concurrent reads and writes while existing rows are scanned.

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
            'Migration 0028 blocked by non-HTTPS URL rows (lessons.meeting_url=%, submissions.answer_url=%, submission_attempts.answer_url=%, admission_requests.profile_url=%). Remediate violating rows before re-running.',
            bad_lessons,
            bad_submissions,
            bad_submission_attempts,
            bad_admission_requests
            USING ERRCODE = '23514';
    END IF;
END
$$;

ALTER TABLE lessons
    VALIDATE CONSTRAINT lessons_meeting_url_https_chk;

ALTER TABLE submissions
    VALIDATE CONSTRAINT submissions_answer_url_https_chk;

ALTER TABLE submission_attempts
    VALIDATE CONSTRAINT submission_attempts_answer_url_https_chk;

ALTER TABLE admission_requests
    VALIDATE CONSTRAINT admission_requests_profile_url_https_chk;
