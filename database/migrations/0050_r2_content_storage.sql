-- Offload assignment/submission text bodies to Cloudflare R2 and store binary attachment metadata.

ALTER TABLE assignments
    ADD COLUMN IF NOT EXISTS content_r2_key TEXT,
    ADD COLUMN IF NOT EXISTS content_sha256 TEXT CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$');

ALTER TABLE submissions
    ADD COLUMN IF NOT EXISTS content_r2_key TEXT,
    ADD COLUMN IF NOT EXISTS content_sha256 TEXT CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$'),
    ADD COLUMN IF NOT EXISTS feedback_r2_key TEXT;

ALTER TABLE submission_attempts
    ADD COLUMN IF NOT EXISTS content_r2_key TEXT,
    ADD COLUMN IF NOT EXISTS content_sha256 TEXT CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$');

ALTER TABLE submission_attempt_reviews
    ADD COLUMN IF NOT EXISTS feedback_r2_key TEXT,
    ADD COLUMN IF NOT EXISTS feedback_sha256 TEXT CHECK (feedback_sha256 IS NULL OR feedback_sha256 ~ '^[0-9a-f]{64}$');

CREATE OR REPLACE FUNCTION guard_submission_snapshot() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE current_submission RECORD; source_attempt RECORD;
BEGIN
    IF NEW.imported THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Runtime snapshots cannot be imported'; END IF;
    IF TG_TABLE_NAME='submission_attempts' THEN
        SELECT * INTO STRICT current_submission FROM submissions WHERE id=NEW.submission_id FOR SHARE;
        IF NEW.source_version<>current_submission.version OR NEW.answer_text IS DISTINCT FROM current_submission.answer_text
            OR NEW.answer_url IS DISTINCT FROM current_submission.answer_url OR NEW.created_at<>current_submission.submitted_at
            OR NEW.content_r2_key IS DISTINCT FROM current_submission.content_r2_key
            OR NEW.content_sha256 IS DISTINCT FROM current_submission.content_sha256
            OR NEW.attempt_no<>(SELECT COALESCE(MAX(attempt_no),0)+1 FROM submission_attempts WHERE submission_id=NEW.submission_id) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Attempt snapshot must match the current submitted answer';
        END IF;
    ELSE
        SELECT * INTO STRICT source_attempt FROM submission_attempts WHERE id=NEW.attempt_id;
        SELECT * INTO STRICT current_submission FROM submissions WHERE id=source_attempt.submission_id FOR SHARE;
        IF current_submission.reviewed_at IS NULL OR NEW.source_version<>current_submission.version
            OR NEW.reviewer_id<>current_submission.reviewer_id OR NEW.score IS DISTINCT FROM current_submission.score
            OR NEW.feedback IS DISTINCT FROM COALESCE(current_submission.feedback,'')
            OR NEW.feedback_r2_key IS DISTINCT FROM current_submission.feedback_r2_key
            OR NEW.created_at<>current_submission.reviewed_at
            OR source_attempt.attempt_no<>(SELECT MAX(attempt_no) FROM submission_attempts WHERE submission_id=current_submission.id) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Review snapshot must match the current reviewed answer';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION capture_submission_snapshot() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE next_attempt UUID; answer_changed BOOLEAN;
BEGIN
    IF TG_OP='INSERT' THEN answer_changed:=TRUE;
    ELSE
        IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Submission version must advance once'; END IF;
        answer_changed:=NEW.answer_text IS DISTINCT FROM OLD.answer_text OR NEW.answer_url IS DISTINCT FROM OLD.answer_url
            OR NEW.content_r2_key IS DISTINCT FROM OLD.content_r2_key
            OR NEW.content_sha256 IS DISTINCT FROM OLD.content_sha256
            OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at OR NEW.reviewer_id IS NULL;
    END IF;
    IF answer_changed THEN
        next_attempt:=gen_random_uuid();
        INSERT INTO submission_attempts(id,submission_id,attempt_no,source_version,answer_text,answer_url,content_r2_key,content_sha256,created_at)
            SELECT next_attempt,NEW.id,COALESCE(MAX(attempt_no),0)+1,NEW.version,NEW.answer_text,NEW.answer_url,NEW.content_r2_key,NEW.content_sha256,NEW.submitted_at
            FROM submission_attempts WHERE submission_id=NEW.id;
    ELSE SELECT id INTO STRICT next_attempt FROM submission_attempts WHERE submission_id=NEW.id ORDER BY attempt_no DESC LIMIT 1;
    END IF;
    IF NEW.reviewed_at IS NOT NULL THEN
        INSERT INTO submission_attempt_reviews(id,attempt_id,source_version,reviewer_id,score,feedback,feedback_r2_key,created_at)
            VALUES(gen_random_uuid(),next_attempt,NEW.version,NEW.reviewer_id,NEW.score,COALESCE(NEW.feedback,''),NEW.feedback_r2_key,NEW.reviewed_at);
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION guard_submission_snapshot(),capture_submission_snapshot() FROM PUBLIC;

CREATE OR REPLACE VIEW assignment_details WITH (security_invoker = true) AS
    SELECT a.id, a.enrollment_id, al.lesson_id, a.teacher_id, a.title,
        a.instructions, a.due_at, a.version, a.created_at, a.focus_skill,
        a.content_r2_key, a.content_sha256
    FROM assignments a LEFT JOIN assignment_lessons al ON al.assignment_id = a.id;

CREATE OR REPLACE VIEW submission_details WITH (security_invoker = true) AS
    SELECT s.id, s.assignment_id, e.student_id, s.answer_text, s.answer_url,
        s.submitted_at, s.reviewer_id, s.reviewed_at, s.score, s.feedback, s.version,
        a_latest.attempt_no,
        CASE WHEN f.request_id IS NULL AND c.request_id IS NULL THEN q.id END AS revision_request_id,
        CASE WHEN f.request_id IS NULL AND c.request_id IS NULL THEN q.instructions END AS revision_instructions,
        CASE WHEN f.request_id IS NULL AND c.request_id IS NULL THEN q.due_at END AS revision_due_at,
        s.content_r2_key, s.content_sha256, s.feedback_r2_key
    FROM submissions s JOIN assignments a ON a.id = s.assignment_id JOIN enrollments e ON e.id = a.enrollment_id
    LEFT JOIN LATERAL (SELECT id, attempt_no FROM submission_attempts WHERE submission_id = s.id ORDER BY attempt_no DESC LIMIT 1) a_latest ON TRUE
    LEFT JOIN submission_attempt_reviews rv ON rv.attempt_id = a_latest.id
    LEFT JOIN submission_revision_requests q ON q.review_id = rv.id
    LEFT JOIN submission_revision_fulfillments f ON f.request_id = q.id
    LEFT JOIN submission_revision_cancellations c ON c.request_id = q.id;

CREATE TABLE IF NOT EXISTS learning_attachments (
    id UUID PRIMARY KEY,
    owner_kind TEXT NOT NULL CHECK (owner_kind IN ('assignment', 'submission')),
    owner_id UUID NOT NULL,
    assignment_id UUID NOT NULL REFERENCES assignments(id),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    uploaded_by UUID NOT NULL REFERENCES users(id),
    file_name TEXT NOT NULL CHECK (length(btrim(file_name)) BETWEEN 1 AND 180),
    mime_type TEXT NOT NULL CHECK (length(btrim(mime_type)) BETWEEN 1 AND 128),
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
    sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    r2_key TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS learning_attachments_owner_active_idx
    ON learning_attachments (owner_kind, owner_id, created_at, id)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS learning_attachments_assignment_active_idx
    ON learning_attachments (assignment_id, owner_kind, created_at, id)
    WHERE deleted_at IS NULL;

GRANT SELECT ON assignment_details, submission_details, learning_attachments TO app_reader;
GRANT SELECT, INSERT, UPDATE ON learning_attachments TO app_writer;
