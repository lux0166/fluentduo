-- Sprint 6: track cancellation actor (student vs center/teacher) for fair teacher QA completion rate

ALTER TABLE lessons
    ADD COLUMN cancelled_by UUID REFERENCES users(id);

CREATE OR REPLACE VIEW lesson_details WITH (security_invoker = true) AS
    SELECT l.id, l.enrollment_id, e.student_id, a.teacher_id, l.availability_id,
        l.starts_at, l.starts_at + INTERVAL '60 minutes' AS ends_at, l.status,
        l.meeting_url, l.cancellation_policy, l.cancellation_reason, l.cancelled_at,
        l.ended_at, l.version, l.created_at, l.lesson_kind,
        lr.previous_lesson_id AS rescheduled_from_id,
        COALESCE(lr.chain_depth, 0)::integer AS reschedule_count,
        lsi.series_id,
        l.cancelled_by
    FROM lessons l
    JOIN enrollments e ON e.id = l.enrollment_id
    JOIN teacher_availabilities a ON a.id = l.availability_id
    LEFT JOIN lesson_reschedules lr ON lr.lesson_id = l.id
    LEFT JOIN lesson_series_items lsi ON lsi.lesson_id = l.id;

GRANT SELECT ON lesson_details TO app_reader;
GRANT SELECT, UPDATE (review_status) ON rubric_definitions TO app_writer;
