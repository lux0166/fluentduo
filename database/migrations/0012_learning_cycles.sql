CREATE TABLE submission_attempts (
    id UUID PRIMARY KEY,
    submission_id UUID NOT NULL REFERENCES submissions(id),
    attempt_no INTEGER NOT NULL CHECK(attempt_no>0),
    source_version INTEGER NOT NULL CHECK(source_version>0),
    answer_text TEXT NOT NULL,
    answer_url TEXT,
    created_at TIMESTAMPTZ NOT NULL,
    imported BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE(submission_id,attempt_no),
    UNIQUE(submission_id,source_version)
);
CREATE TABLE submission_attempt_reviews (
    id UUID PRIMARY KEY,
    attempt_id UUID NOT NULL REFERENCES submission_attempts(id),
    source_version INTEGER NOT NULL CHECK(source_version>0),
    reviewer_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    score NUMERIC(5,2) NOT NULL CHECK(score BETWEEN 0 AND 100),
    feedback TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    imported BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE(attempt_id,source_version)
);
-- Only the surviving projection can be imported. Earlier overwritten answers are unknown.
INSERT INTO submission_attempts(id,submission_id,attempt_no,source_version,answer_text,answer_url,created_at,imported)
    SELECT id,id,1,version,answer_text,answer_url,submitted_at,TRUE FROM submissions;
INSERT INTO submission_attempt_reviews(id,attempt_id,source_version,reviewer_id,score,feedback,created_at,imported)
    SELECT id,id,version,reviewer_id,score,COALESCE(feedback,''),reviewed_at,TRUE FROM submissions WHERE reviewed_at IS NOT NULL;

CREATE FUNCTION guard_submission_snapshot() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE current_submission RECORD; source_attempt RECORD;
BEGIN
    IF NEW.imported THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Runtime snapshots cannot be imported'; END IF;
    IF TG_TABLE_NAME='submission_attempts' THEN
        SELECT * INTO STRICT current_submission FROM submissions WHERE id=NEW.submission_id FOR SHARE;
        IF NEW.source_version<>current_submission.version OR NEW.answer_text IS DISTINCT FROM current_submission.answer_text
            OR NEW.answer_url IS DISTINCT FROM current_submission.answer_url OR NEW.created_at<>current_submission.submitted_at
            OR NEW.attempt_no<>(SELECT COALESCE(MAX(attempt_no),0)+1 FROM submission_attempts WHERE submission_id=NEW.submission_id) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Attempt snapshot must match the current submitted answer';
        END IF;
    ELSE
        SELECT * INTO STRICT source_attempt FROM submission_attempts WHERE id=NEW.attempt_id;
        SELECT * INTO STRICT current_submission FROM submissions WHERE id=source_attempt.submission_id FOR SHARE;
        IF current_submission.reviewed_at IS NULL OR NEW.source_version<>current_submission.version
            OR NEW.reviewer_id<>current_submission.reviewer_id OR NEW.score IS DISTINCT FROM current_submission.score
            OR NEW.feedback IS DISTINCT FROM COALESCE(current_submission.feedback,'') OR NEW.created_at<>current_submission.reviewed_at
            OR source_attempt.attempt_no<>(SELECT MAX(attempt_no) FROM submission_attempts WHERE submission_id=current_submission.id) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Review snapshot must match the current reviewed answer';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER submission_attempt_guard BEFORE INSERT ON submission_attempts FOR EACH ROW EXECUTE FUNCTION guard_submission_snapshot();
CREATE TRIGGER submission_review_guard BEFORE INSERT ON submission_attempt_reviews FOR EACH ROW EXECUTE FUNCTION guard_submission_snapshot();
CREATE FUNCTION capture_submission_snapshot() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE next_attempt UUID; answer_changed BOOLEAN;
BEGIN
    IF TG_OP='INSERT' THEN answer_changed:=TRUE;
    ELSE
        IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Submission version must advance once'; END IF;
        answer_changed:=NEW.answer_text IS DISTINCT FROM OLD.answer_text OR NEW.answer_url IS DISTINCT FROM OLD.answer_url
            OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at OR NEW.reviewer_id IS NULL;
    END IF;
    IF answer_changed THEN
        next_attempt:=gen_random_uuid();
        INSERT INTO submission_attempts(id,submission_id,attempt_no,source_version,answer_text,answer_url,created_at)
            SELECT next_attempt,NEW.id,COALESCE(MAX(attempt_no),0)+1,NEW.version,NEW.answer_text,NEW.answer_url,NEW.submitted_at
            FROM submission_attempts WHERE submission_id=NEW.id;
    ELSE SELECT id INTO STRICT next_attempt FROM submission_attempts WHERE submission_id=NEW.id ORDER BY attempt_no DESC LIMIT 1;
    END IF;
    IF NEW.reviewed_at IS NOT NULL THEN
        INSERT INTO submission_attempt_reviews(id,attempt_id,source_version,reviewer_id,score,feedback,created_at)
            VALUES(gen_random_uuid(),next_attempt,NEW.version,NEW.reviewer_id,NEW.score,COALESCE(NEW.feedback,''),NEW.reviewed_at);
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER submission_snapshot_capture AFTER INSERT OR UPDATE ON submissions FOR EACH ROW EXECUTE FUNCTION capture_submission_snapshot();

CREATE TABLE submission_revision_requests (
    id UUID PRIMARY KEY,
    review_id UUID NOT NULL REFERENCES submission_attempt_reviews(id),
    request_no INTEGER NOT NULL CHECK(request_no>0),
    requested_by UUID NOT NULL REFERENCES teacher_profiles(user_id),
    instructions TEXT NOT NULL CHECK(length(btrim(instructions)) BETWEEN 1 AND 5000),
    due_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    CHECK(due_at>created_at)
);
CREATE INDEX submission_revision_review_idx ON submission_revision_requests(review_id,request_no DESC);
CREATE TABLE submission_revision_fulfillments (
    request_id UUID PRIMARY KEY REFERENCES submission_revision_requests(id),
    attempt_id UUID NOT NULL UNIQUE REFERENCES submission_attempts(id)
);
CREATE TABLE submission_revision_cancellations (
    request_id UUID PRIMARY KEY REFERENCES submission_revision_requests(id),
    cancelled_by UUID NOT NULL REFERENCES teacher_profiles(user_id),
    reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000),
    created_at TIMESTAMPTZ NOT NULL
);
CREATE FUNCTION guard_revision_cycle() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE parent_id UUID; source_version INTEGER; source_number INTEGER; actual_version INTEGER; newest_number INTEGER; target RECORD;
BEGIN
    IF TG_TABLE_NAME='submission_revision_requests' THEN
        SELECT a.submission_id,r.source_version,a.attempt_no INTO STRICT parent_id,source_version,source_number
            FROM submission_attempt_reviews r JOIN submission_attempts a ON a.id=r.attempt_id WHERE r.id=NEW.review_id;
        SELECT version INTO STRICT actual_version FROM submissions WHERE id=parent_id FOR UPDATE;
        SELECT MAX(attempt_no) INTO newest_number FROM submission_attempts WHERE submission_id=parent_id;
        IF actual_version<>source_version OR source_number<>newest_number
            OR NEW.request_no<>(SELECT COALESCE(MAX(q.request_no),0)+1 FROM submission_revision_requests q
                JOIN submission_attempt_reviews r ON r.id=q.review_id JOIN submission_attempts a ON a.id=r.attempt_id WHERE a.submission_id=parent_id)
            OR EXISTS(SELECT 1 FROM submission_revision_requests q JOIN submission_attempt_reviews r ON r.id=q.review_id
                JOIN submission_attempts a ON a.id=r.attempt_id WHERE a.submission_id=parent_id AND q.due_at>NEW.created_at
                AND NOT EXISTS(SELECT 1 FROM submission_revision_fulfillments f WHERE f.request_id=q.id)
                AND NOT EXISTS(SELECT 1 FROM submission_revision_cancellations c WHERE c.request_id=q.id)) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Revision requires the latest review and no other open request';
        END IF;
    ELSE
        SELECT a.submission_id,a.attempt_no INTO STRICT parent_id,source_number FROM submission_revision_requests q
            JOIN submission_attempt_reviews r ON r.id=q.review_id JOIN submission_attempts a ON a.id=r.attempt_id WHERE q.id=NEW.request_id;
        PERFORM id FROM submissions WHERE id=parent_id FOR UPDATE;
        IF EXISTS(SELECT 1 FROM submission_revision_fulfillments WHERE request_id=NEW.request_id)
            OR EXISTS(SELECT 1 FROM submission_revision_cancellations WHERE request_id=NEW.request_id) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Revision request has already ended';
        END IF;
        IF TG_TABLE_NAME='submission_revision_fulfillments' THEN
            SELECT * INTO STRICT target FROM submission_attempts WHERE id=NEW.attempt_id;
            IF target.submission_id<>parent_id OR target.attempt_no<=source_number THEN
                RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Revision fulfillment requires a newer answer of the same submission';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER revision_request_guard BEFORE INSERT ON submission_revision_requests FOR EACH ROW EXECUTE FUNCTION guard_revision_cycle();
CREATE TRIGGER revision_fulfillment_guard BEFORE INSERT ON submission_revision_fulfillments FOR EACH ROW EXECUTE FUNCTION guard_revision_cycle();
CREATE TRIGGER revision_cancellation_guard BEFORE INSERT ON submission_revision_cancellations FOR EACH ROW EXECUTE FUNCTION guard_revision_cycle();

CREATE OR REPLACE VIEW submission_details WITH (security_invoker=true) AS
    SELECT s.id,s.assignment_id,e.student_id,s.answer_text,s.answer_url,s.submitted_at,s.reviewer_id,s.reviewed_at,s.score,s.feedback,s.version,
        latest.attempt_no,
        CASE WHEN f.request_id IS NULL AND c.request_id IS NULL THEN q.id END AS revision_request_id,
        CASE WHEN f.request_id IS NULL AND c.request_id IS NULL THEN q.instructions END AS revision_instructions,
        CASE WHEN f.request_id IS NULL AND c.request_id IS NULL THEN q.due_at END AS revision_due_at
    FROM submissions s JOIN assignments a ON a.id=s.assignment_id JOIN enrollments e ON e.id=a.enrollment_id
    JOIN LATERAL(SELECT * FROM submission_attempts WHERE submission_id=s.id ORDER BY attempt_no DESC LIMIT 1) latest ON TRUE
    LEFT JOIN LATERAL(SELECT q.* FROM submission_revision_requests q JOIN submission_attempt_reviews r ON r.id=q.review_id
        WHERE r.attempt_id=latest.id ORDER BY q.request_no DESC LIMIT 1) q ON TRUE
    LEFT JOIN submission_revision_fulfillments f ON f.request_id=q.id LEFT JOIN submission_revision_cancellations c ON c.request_id=q.id;

-- A later reviewed answer/version may provide new evidence without overwriting earlier observations.
DROP INDEX goal_evidence_submission_idx;
CREATE UNIQUE INDEX goal_evidence_submission_idx ON learning_goal_evidence(item_id,submission_id,source_version) WHERE submission_id IS NOT NULL;

CREATE TABLE reassessment_checkpoints (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    baseline_assessment_id UUID NOT NULL REFERENCES assessments(id),
    plan_id UUID REFERENCES learning_plans(id),
    trigger_kind TEXT NOT NULL CHECK(trigger_kind IN ('date','completed_lessons')),
    due_date DATE,
    completed_lessons INTEGER CHECK(completed_lessons BETWEEN 1 AND 10000),
    baseline_completed_count INTEGER NOT NULL CHECK(baseline_completed_count>=0),
    reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000),
    created_by UUID NOT NULL REFERENCES teacher_profiles(user_id),
    created_at TIMESTAMPTZ NOT NULL,
    CHECK((trigger_kind='date' AND due_date IS NOT NULL AND completed_lessons IS NULL)
       OR (trigger_kind='completed_lessons' AND completed_lessons IS NOT NULL AND due_date IS NULL))
);
CREATE INDEX reassessment_checkpoint_enrollment_idx ON reassessment_checkpoints(enrollment_id,created_at DESC,id DESC);
CREATE TABLE reassessment_checkpoint_outcomes (
    checkpoint_id UUID PRIMARY KEY REFERENCES reassessment_checkpoints(id),
    assessment_id UUID NOT NULL UNIQUE REFERENCES assessments(id),
    recorded_by UUID NOT NULL REFERENCES teacher_profiles(user_id),
    created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE reassessment_checkpoint_cancellations (
    checkpoint_id UUID PRIMARY KEY REFERENCES reassessment_checkpoints(id),
    cancelled_by UUID NOT NULL REFERENCES teacher_profiles(user_id),
    reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000),
    created_at TIMESTAMPTZ NOT NULL
);
CREATE FUNCTION guard_reassessment_cycle() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE checkpoint RECORD; baseline RECORD; measurement RECORD;
BEGIN
    IF TG_TABLE_NAME='reassessment_checkpoints' THEN
        PERFORM id FROM enrollments WHERE id=NEW.enrollment_id FOR UPDATE;
        SELECT * INTO STRICT baseline FROM assessments WHERE id=NEW.baseline_assessment_id;
        IF baseline.enrollment_id<>NEW.enrollment_id OR baseline.status<>'published'
            OR EXISTS(SELECT 1 FROM assessment_corrections r WHERE r.assessment_id=baseline.id)
            OR NEW.baseline_completed_count<>(SELECT count(*) FROM lessons WHERE enrollment_id=NEW.enrollment_id AND status='completed')
            OR (NEW.plan_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM learning_plans WHERE id=NEW.plan_id AND enrollment_id=NEW.enrollment_id AND status='published')) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Checkpoint requires an effective baseline and current enrollment context';
        END IF;
    ELSE
        SELECT * INTO STRICT checkpoint FROM reassessment_checkpoints WHERE id=NEW.checkpoint_id;
        PERFORM id FROM enrollments WHERE id=checkpoint.enrollment_id FOR UPDATE;
        IF EXISTS(SELECT 1 FROM reassessment_checkpoint_outcomes WHERE checkpoint_id=checkpoint.id)
            OR EXISTS(SELECT 1 FROM reassessment_checkpoint_cancellations WHERE checkpoint_id=checkpoint.id) THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Checkpoint has already ended';
        END IF;
        IF TG_TABLE_NAME='reassessment_checkpoint_outcomes' THEN
            SELECT * INTO STRICT baseline FROM assessments WHERE id=checkpoint.baseline_assessment_id;
            SELECT a.*,d.supersedes_id INTO STRICT measurement FROM assessments a JOIN assessment_details d ON d.id=a.id WHERE a.id=NEW.assessment_id;
            IF measurement.enrollment_id<>checkpoint.enrollment_id OR measurement.rubric_version<>baseline.rubric_version
                OR measurement.status<>'published' OR measurement.supersedes_id IS NOT NULL
                OR measurement.assessed_at<=baseline.assessed_at OR measurement.assessed_at<checkpoint.created_at
                THEN
                RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Checkpoint outcome requires a new effective published measurement with the same rubric';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER reassessment_checkpoint_guard BEFORE INSERT ON reassessment_checkpoints FOR EACH ROW EXECUTE FUNCTION guard_reassessment_cycle();
CREATE TRIGGER reassessment_outcome_guard BEFORE INSERT ON reassessment_checkpoint_outcomes FOR EACH ROW EXECUTE FUNCTION guard_reassessment_cycle();
CREATE TRIGGER reassessment_cancellation_guard BEFORE INSERT ON reassessment_checkpoint_cancellations FOR EACH ROW EXECUTE FUNCTION guard_reassessment_cycle();

GRANT SELECT ON submission_attempts,submission_attempt_reviews,submission_revision_requests,submission_revision_fulfillments,submission_revision_cancellations,
    reassessment_checkpoints,reassessment_checkpoint_outcomes,reassessment_checkpoint_cancellations TO app_reader;
GRANT INSERT ON submission_attempts,submission_attempt_reviews,submission_revision_requests,submission_revision_fulfillments,submission_revision_cancellations,
    reassessment_checkpoints,reassessment_checkpoint_outcomes,reassessment_checkpoint_cancellations TO app_writer;
REVOKE ALL ON FUNCTION guard_submission_snapshot(),capture_submission_snapshot(),guard_revision_cycle(),guard_reassessment_cycle() FROM PUBLIC;
