-- Published items retain their identity. A new revision explicitly names its source.
CREATE TABLE learning_item_lineage (
    item_id UUID PRIMARY KEY REFERENCES learning_plan_items(id) ON DELETE CASCADE,
    source_item_id UUID NOT NULL REFERENCES learning_plan_items(id),
    CHECK (item_id <> source_item_id)
);
CREATE INDEX learning_item_lineage_source_idx ON learning_item_lineage(source_item_id);
CREATE FUNCTION guard_item_lineage() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE child RECORD; parent RECORD;
BEGIN
    SELECT p.enrollment_id,p.revision,i.skill INTO STRICT child
        FROM learning_plan_items i JOIN learning_plans p ON p.id=i.plan_id WHERE i.id=NEW.item_id;
    SELECT p.enrollment_id,p.revision,p.published_at,i.skill INTO STRICT parent
        FROM learning_plan_items i JOIN learning_plans p ON p.id=i.plan_id WHERE i.id=NEW.source_item_id;
    IF parent.published_at IS NULL OR child.enrollment_id<>parent.enrollment_id
        OR child.revision<=parent.revision OR child.skill<>parent.skill THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Goal lineage requires an earlier published goal of the same enrollment and skill';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER item_lineage_guard BEFORE INSERT ON learning_item_lineage FOR EACH ROW EXECUTE FUNCTION guard_item_lineage();

CREATE TABLE lesson_learning_goals (
    lesson_id UUID NOT NULL REFERENCES lessons(id),
    item_id UUID NOT NULL REFERENCES learning_plan_items(id),
    PRIMARY KEY(lesson_id,item_id)
);
CREATE TABLE assignment_learning_goals (
    assignment_id UUID NOT NULL REFERENCES assignments(id),
    item_id UUID NOT NULL REFERENCES learning_plan_items(id),
    PRIMARY KEY(assignment_id,item_id)
);
CREATE INDEX lesson_learning_goals_item_idx ON lesson_learning_goals(item_id);
CREATE INDEX assignment_learning_goals_item_idx ON assignment_learning_goals(item_id);
CREATE FUNCTION guard_activity_goal() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE activity_enrollment UUID; goal_enrollment UUID; goal_status TEXT;
BEGIN
    IF TG_TABLE_NAME='lesson_learning_goals' THEN
        SELECT enrollment_id INTO STRICT activity_enrollment FROM lessons WHERE id=NEW.lesson_id FOR SHARE;
    ELSE
        SELECT enrollment_id INTO STRICT activity_enrollment FROM assignments WHERE id=NEW.assignment_id FOR SHARE;
    END IF;
    SELECT p.enrollment_id,p.status INTO STRICT goal_enrollment,goal_status
        FROM learning_plans p JOIN learning_plan_items i ON i.plan_id=p.id WHERE i.id=NEW.item_id FOR SHARE OF p;
    IF activity_enrollment<>goal_enrollment OR goal_status<>'published' THEN
        RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='New activity links require a current published goal of the same enrollment';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER lesson_goal_scope BEFORE INSERT ON lesson_learning_goals FOR EACH ROW EXECUTE FUNCTION guard_activity_goal();
CREATE TRIGGER assignment_goal_scope BEFORE INSERT ON assignment_learning_goals FOR EACH ROW EXECUTE FUNCTION guard_activity_goal();

-- Excerpts are immutable observations of a source version, not a mutable copy of its current state.
CREATE TABLE learning_goal_evidence (
    id UUID PRIMARY KEY,
    item_id UUID NOT NULL REFERENCES learning_plan_items(id),
    lesson_id UUID REFERENCES lessons(id),
    submission_id UUID REFERENCES submissions(id),
    assessment_id UUID REFERENCES assessments(id),
    source_version INTEGER NOT NULL CHECK(source_version>0),
    source_excerpt TEXT NOT NULL CHECK(length(source_excerpt) BETWEEN 1 AND 5000),
    source_score NUMERIC(5,2) CHECK(source_score BETWEEN 0 AND 100),
    attainment TEXT NOT NULL CHECK(attainment IN ('needs_practice','with_support','independent')),
    comment TEXT NOT NULL CHECK(length(btrim(comment)) BETWEEN 1 AND 2000),
    recorded_by UUID NOT NULL REFERENCES teacher_profiles(user_id),
    created_at TIMESTAMPTZ NOT NULL,
    CHECK(num_nonnulls(lesson_id,submission_id,assessment_id)=1),
    FOREIGN KEY(lesson_id,item_id) REFERENCES lesson_learning_goals(lesson_id,item_id)
);
CREATE UNIQUE INDEX goal_evidence_lesson_idx ON learning_goal_evidence(item_id,lesson_id) WHERE lesson_id IS NOT NULL;
CREATE UNIQUE INDEX goal_evidence_submission_idx ON learning_goal_evidence(item_id,submission_id) WHERE submission_id IS NOT NULL;
CREATE UNIQUE INDEX goal_evidence_assessment_idx ON learning_goal_evidence(item_id,assessment_id) WHERE assessment_id IS NOT NULL;
CREATE INDEX goal_evidence_page_idx ON learning_goal_evidence(item_id,created_at DESC,id DESC);
CREATE FUNCTION guard_goal_evidence() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE goal_enrollment UUID; source_enrollment UUID; source_state TEXT; actual_version INTEGER;
BEGIN
    SELECT p.enrollment_id INTO STRICT goal_enrollment FROM learning_plans p
        JOIN learning_plan_items i ON i.plan_id=p.id WHERE i.id=NEW.item_id AND p.published_at IS NOT NULL FOR SHARE OF p;
    IF NEW.lesson_id IS NOT NULL THEN
        SELECT l.enrollment_id,l.status,n.version INTO STRICT source_enrollment,source_state,actual_version
            FROM lessons l JOIN lesson_notes n ON n.lesson_id=l.id WHERE l.id=NEW.lesson_id FOR SHARE OF l,n;
        IF source_state<>'completed' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Lesson is not completed'; END IF;
    ELSIF NEW.submission_id IS NOT NULL THEN
        SELECT a.enrollment_id,CASE WHEN s.reviewed_at IS NOT NULL THEN 'reviewed' ELSE 'pending' END,s.version
            INTO STRICT source_enrollment,source_state,actual_version
            FROM submissions s JOIN assignments a ON a.id=s.assignment_id
            JOIN assignment_learning_goals g ON g.assignment_id=a.id AND g.item_id=NEW.item_id
            WHERE s.id=NEW.submission_id FOR SHARE OF s,a;
        IF source_state<>'reviewed' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Submission is not reviewed'; END IF;
    ELSE
        SELECT a.enrollment_id,a.status,a.version INTO STRICT source_enrollment,source_state,actual_version
            FROM assessments a WHERE a.id=NEW.assessment_id FOR SHARE;
        IF source_state<>'published' OR EXISTS(SELECT 1 FROM assessment_details r WHERE r.supersedes_id=NEW.assessment_id AND r.status='published') THEN
            RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Assessment is not an effective published result';
        END IF;
    END IF;
    IF goal_enrollment<>source_enrollment OR actual_version<>NEW.source_version THEN
        RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Evidence source scope/version conflict';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER goal_evidence_scope BEFORE INSERT ON learning_goal_evidence FOR EACH ROW EXECUTE FUNCTION guard_goal_evidence();
CREATE FUNCTION guard_assignment_goal_removal() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS(SELECT 1 FROM learning_goal_evidence e JOIN submissions s ON s.id=e.submission_id
        WHERE e.item_id=OLD.item_id AND s.assignment_id=OLD.assignment_id) THEN
        RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='An evidence source link cannot be removed';
    END IF;
    RETURN OLD;
END;
$$;
CREATE TRIGGER assignment_goal_removal BEFORE DELETE ON assignment_learning_goals FOR EACH ROW EXECUTE FUNCTION guard_assignment_goal_removal();

GRANT SELECT ON learning_item_lineage,lesson_learning_goals,assignment_learning_goals,learning_goal_evidence TO app_reader;
GRANT INSERT ON learning_item_lineage TO app_writer;
GRANT INSERT,DELETE ON lesson_learning_goals,assignment_learning_goals TO app_writer;
GRANT INSERT ON learning_goal_evidence TO app_writer;
REVOKE ALL ON FUNCTION guard_item_lineage(),guard_activity_goal(),guard_goal_evidence(),guard_assignment_goal_removal() FROM PUBLIC;
