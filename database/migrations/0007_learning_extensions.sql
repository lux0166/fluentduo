-- Progress is an observation independent of the immutable published plan content.
CREATE TABLE learning_stage_progress (
    item_id UUID PRIMARY KEY REFERENCES learning_plan_items(id),
    status TEXT NOT NULL CHECK (status IN ('not_started', 'in_progress', 'completed')),
    reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
    updated_by UUID NOT NULL REFERENCES teacher_profiles(user_id),
    updated_at TIMESTAMPTZ NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0)
);
CREATE FUNCTION guard_learning_stage_progress() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE plan_status TEXT;
BEGIN
    SELECT p.status INTO STRICT plan_status FROM learning_plans p
        JOIN learning_plan_items i ON i.plan_id=p.id WHERE i.id=NEW.item_id FOR SHARE OF p;
    IF plan_status <> 'published' THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Progress requires a currently published plan';
    END IF;
    IF TG_OP='UPDATE' THEN
        IF NEW.item_id IS DISTINCT FROM OLD.item_id OR NEW.version <> OLD.version+1 THEN
            RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Progress identity/version conflict';
        END IF;
    ELSIF NEW.version <> 1 THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Initial progress version must be one';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER learning_stage_progress_guard BEFORE INSERT OR UPDATE ON learning_stage_progress
    FOR EACH ROW EXECUTE FUNCTION guard_learning_stage_progress();

-- Student identity is derived from lesson -> enrollment, never duplicated here.
CREATE TABLE lesson_feedback (
    lesson_id UUID PRIMARY KEY REFERENCES lessons(id),
    satisfaction SMALLINT NOT NULL CHECK (satisfaction BETWEEN 1 AND 5),
    content_fit SMALLINT NOT NULL CHECK (content_fit BETWEEN 1 AND 5),
    comment TEXT NOT NULL DEFAULT '' CHECK (length(comment) <= 2000),
    created_at TIMESTAMPTZ NOT NULL
);
CREATE FUNCTION guard_lesson_feedback() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE lesson_status TEXT; completed_at TIMESTAMPTZ;
BEGIN
    SELECT status,ended_at INTO STRICT lesson_status,completed_at FROM lessons WHERE id=NEW.lesson_id FOR SHARE;
    IF lesson_status <> 'completed' OR completed_at IS NULL OR NEW.created_at < completed_at
        OR NEW.created_at > completed_at + INTERVAL '30 days' THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Feedback requires a completed lesson within 30 days';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER lesson_feedback_guard BEFORE INSERT ON lesson_feedback
    FOR EACH ROW EXECUTE FUNCTION guard_lesson_feedback();
GRANT SELECT ON learning_stage_progress,lesson_feedback TO app_reader;
GRANT INSERT,UPDATE ON learning_stage_progress TO app_writer;
GRANT INSERT ON lesson_feedback TO app_writer;
REVOKE ALL ON FUNCTION guard_learning_stage_progress(),guard_lesson_feedback() FROM PUBLIC;
