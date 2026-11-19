ALTER TABLE courses
    ADD COLUMN onboarding_policy TEXT NOT NULL DEFAULT 'flexible'
    CHECK (onboarding_policy IN ('flexible', 'diagnostic_required'));

ALTER TABLE enrollments
    ADD COLUMN onboarding_policy_snapshot TEXT NOT NULL DEFAULT 'flexible'
    CHECK (onboarding_policy_snapshot IN ('flexible', 'diagnostic_required'));

ALTER TABLE lessons
    ADD COLUMN lesson_kind TEXT NOT NULL DEFAULT 'regular'
    CHECK (lesson_kind IN ('diagnostic', 'regular'));

CREATE OR REPLACE VIEW lesson_details WITH (security_invoker = true) AS
    SELECT l.id, l.enrollment_id, e.student_id, a.teacher_id, l.availability_id,
        l.starts_at, l.starts_at + INTERVAL '60 minutes' AS ends_at, l.status,
        l.meeting_url, l.cancellation_policy, l.cancellation_reason, l.cancelled_at,
        l.ended_at, l.version, l.created_at, l.lesson_kind
    FROM lessons l JOIN enrollments e ON e.id = l.enrollment_id
    JOIN teacher_availabilities a ON a.id = l.availability_id;

GRANT SELECT ON lesson_details TO app_reader;
