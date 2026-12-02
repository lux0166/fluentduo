-- F09: Assignment edit/soft-delete, file-first draft submissions, lesson/library attachments, and teaching resource library.

CREATE TABLE IF NOT EXISTS teaching_resources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id),
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'shared_center')),
    kind TEXT NOT NULL CHECK (kind IN ('assignment_template', 'lesson_material', 'worksheet')),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    skill TEXT NULL CHECK (skill IS NULL OR skill IN ('listening', 'speaking', 'reading', 'writing')),
    cefr_level TEXT NULL CHECK (cefr_level IS NULL OR char_length(btrim(cefr_level)) BETWEEN 1 AND 32),
    content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS teaching_resources_owner_active_idx
    ON teaching_resources (owner_id, updated_at DESC, id DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS teaching_resources_shared_active_idx
    ON teaching_resources (visibility, updated_at DESC, id DESC)
    WHERE deleted_at IS NULL;

GRANT SELECT ON teaching_resources TO app_reader;
GRANT SELECT, INSERT, UPDATE ON teaching_resources TO app_writer;

ALTER TABLE assignments
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS template_id UUID NULL REFERENCES teaching_resources(id);

CREATE INDEX IF NOT EXISTS assignments_active_enrollment_idx
    ON assignments (enrollment_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;

ALTER TABLE submissions
    ALTER COLUMN submitted_at DROP NOT NULL,
    ALTER COLUMN submitted_at DROP DEFAULT;

ALTER TABLE submissions
    DROP CONSTRAINT IF EXISTS submissions_draft_unreviewed_chk,
    ADD CONSTRAINT submissions_draft_unreviewed_chk
    CHECK (submitted_at IS NOT NULL OR (reviewer_id IS NULL AND reviewed_at IS NULL AND score IS NULL));

CREATE OR REPLACE FUNCTION capture_submission_snapshot() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE next_attempt UUID; answer_changed BOOLEAN;
BEGIN
    IF NEW.submitted_at IS NULL THEN
        IF TG_OP = 'UPDATE' AND OLD.submitted_at IS NOT NULL THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Submitted submission cannot revert to draft';
        END IF;
        IF NEW.reviewed_at IS NOT NULL THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Draft submission cannot be reviewed';
        END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND OLD.submitted_at IS NULL) THEN
        IF TG_OP = 'UPDATE' AND NEW.version <> OLD.version + 1 THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Submission version must advance once';
        END IF;
        answer_changed := TRUE;
    ELSE
        IF NEW.version <> OLD.version + 1 THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Submission version must advance once';
        END IF;
        answer_changed := NEW.answer_text IS DISTINCT FROM OLD.answer_text
            OR NEW.answer_url IS DISTINCT FROM OLD.answer_url
            OR NEW.content_r2_key IS DISTINCT FROM OLD.content_r2_key
            OR NEW.content_sha256 IS DISTINCT FROM OLD.content_sha256
            OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
            OR NEW.reviewer_id IS NULL;
    END IF;
    IF answer_changed THEN
        next_attempt := gen_random_uuid();
        INSERT INTO submission_attempts(id,submission_id,attempt_no,source_version,answer_text,answer_url,content_r2_key,content_sha256,created_at)
            SELECT next_attempt,NEW.id,COALESCE(MAX(attempt_no),0)+1,NEW.version,NEW.answer_text,NEW.answer_url,NEW.content_r2_key,NEW.content_sha256,NEW.submitted_at
            FROM submission_attempts WHERE submission_id=NEW.id;
    ELSE
        SELECT id INTO STRICT next_attempt FROM submission_attempts WHERE submission_id=NEW.id ORDER BY attempt_no DESC LIMIT 1;
    END IF;
    IF NEW.reviewed_at IS NOT NULL THEN
        INSERT INTO submission_attempt_reviews(id,attempt_id,source_version,reviewer_id,score,feedback,feedback_r2_key,created_at)
            VALUES(gen_random_uuid(),next_attempt,NEW.version,NEW.reviewer_id,NEW.score,COALESCE(NEW.feedback,''),NEW.feedback_r2_key,NEW.reviewed_at);
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION capture_submission_snapshot() FROM PUBLIC;

CREATE OR REPLACE VIEW assignment_details WITH (security_invoker = true) AS
    SELECT a.id, a.enrollment_id, al.lesson_id, a.teacher_id, a.title,
        a.instructions, a.due_at, a.version, a.created_at, a.focus_skill,
        a.content_r2_key, a.content_sha256, a.template_id
    FROM assignments a
    LEFT JOIN assignment_lessons al ON al.assignment_id = a.id
    WHERE a.deleted_at IS NULL;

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
    LEFT JOIN submission_revision_cancellations c ON c.request_id = q.id
    WHERE s.submitted_at IS NOT NULL AND a.deleted_at IS NULL;

GRANT SELECT ON assignment_details, submission_details TO app_reader;

ALTER TABLE learning_attachments
    ALTER COLUMN assignment_id DROP NOT NULL,
    ALTER COLUMN enrollment_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS lesson_id UUID NULL REFERENCES lessons(id),
    ADD COLUMN IF NOT EXISTS resource_id UUID NULL REFERENCES teaching_resources(id);

DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'learning_attachments'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%owner_kind%'
    LOOP
        EXECUTE format('ALTER TABLE learning_attachments DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE learning_attachments
    DROP CONSTRAINT IF EXISTS learning_attachments_owner_scope_check,
    ADD CONSTRAINT learning_attachments_owner_kind_check
        CHECK (owner_kind IN ('assignment', 'submission', 'lesson', 'lesson_note', 'library_resource')),
    ADD CONSTRAINT learning_attachments_owner_scope_check
        CHECK (
            (owner_kind IN ('assignment', 'submission') AND assignment_id IS NOT NULL AND enrollment_id IS NOT NULL AND lesson_id IS NULL AND resource_id IS NULL)
            OR (owner_kind IN ('lesson', 'lesson_note') AND lesson_id IS NOT NULL AND enrollment_id IS NOT NULL AND assignment_id IS NULL AND resource_id IS NULL)
            OR (owner_kind = 'library_resource' AND resource_id IS NOT NULL AND assignment_id IS NULL AND lesson_id IS NULL AND enrollment_id IS NULL)
        );

CREATE INDEX IF NOT EXISTS learning_attachments_lesson_active_idx
    ON learning_attachments (lesson_id, owner_kind, created_at, id)
    WHERE deleted_at IS NULL AND lesson_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS learning_attachments_resource_active_idx
    ON learning_attachments (resource_id, created_at, id)
    WHERE deleted_at IS NULL AND resource_id IS NOT NULL;

GRANT SELECT ON learning_attachments TO app_reader;
GRANT SELECT, INSERT, UPDATE ON learning_attachments TO app_writer;
