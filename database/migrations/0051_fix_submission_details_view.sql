-- Restore LATERAL single-row join for latest revision request in submission_details view.
CREATE OR REPLACE VIEW submission_details WITH (security_invoker = true) AS
    SELECT s.id, s.assignment_id, e.student_id, s.answer_text, s.answer_url,
        s.submitted_at, s.reviewer_id, s.reviewed_at, s.score, s.feedback, s.version,
        latest.attempt_no,
        CASE WHEN f.request_id IS NULL AND c.request_id IS NULL THEN q.id END AS revision_request_id,
        CASE WHEN f.request_id IS NULL AND c.request_id IS NULL THEN q.instructions END AS revision_instructions,
        CASE WHEN f.request_id IS NULL AND c.request_id IS NULL THEN q.due_at END AS revision_due_at,
        s.content_r2_key, s.content_sha256, s.feedback_r2_key
    FROM submissions s
    JOIN assignments a ON a.id = s.assignment_id
    JOIN enrollments e ON e.id = a.enrollment_id
    JOIN LATERAL (
        SELECT * FROM submission_attempts WHERE submission_id = s.id ORDER BY attempt_no DESC LIMIT 1
    ) latest ON TRUE
    LEFT JOIN LATERAL (
        SELECT q.* FROM submission_revision_requests q
        JOIN submission_attempt_reviews r ON r.id = q.review_id
        WHERE r.attempt_id = latest.id
        ORDER BY q.request_no DESC LIMIT 1
    ) q ON TRUE
    LEFT JOIN submission_revision_fulfillments f ON f.request_id = q.id
    LEFT JOIN submission_revision_cancellations c ON c.request_id = q.id;

GRANT SELECT ON submission_details TO app_reader;
