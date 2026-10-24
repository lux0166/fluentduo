-- Normalize stored business facts. Read views retain the public transport shape.
-- Stop the API before this migration: old writers are intentionally not supported.
-- The runner wraps this entire migration in one transaction.
LOCK TABLE lessons, teacher_availabilities, enrollments, credit_entries,
    assessments, assignments, lesson_notes, submissions IN ACCESS EXCLUSIVE MODE;

-- Never silently reinterpret historical ledger amounts or ownership.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM credit_entries c JOIN payment_records p ON p.id = c.payment_id
        WHERE c.kind = 'grant' AND c.available_delta <> p.credit_units
    ) OR EXISTS (
        SELECT 1 FROM submissions s JOIN assignments a ON a.id = s.assignment_id
        JOIN enrollments e ON e.id = a.enrollment_id WHERE s.student_id <> e.student_id
    ) THEN
        RAISE EXCEPTION 'Normalization preflight: inconsistent historical credit or submission ownership';
    END IF;
END;
$$;

CREATE TABLE assessment_lessons (
    assessment_id UUID PRIMARY KEY REFERENCES assessments(id),
    lesson_id UUID NOT NULL REFERENCES lessons(id)
);
INSERT INTO assessment_lessons(assessment_id, lesson_id)
    SELECT id, lesson_id FROM assessments WHERE lesson_id IS NOT NULL;

CREATE TABLE assessment_corrections (
    assessment_id UUID PRIMARY KEY REFERENCES assessments(id),
    supersedes_id UUID NOT NULL UNIQUE REFERENCES assessments(id),
    reason TEXT NOT NULL,
    CHECK (assessment_id <> supersedes_id)
);
INSERT INTO assessment_corrections(assessment_id, supersedes_id, reason)
    SELECT id, supersedes_id, correction_reason FROM assessments WHERE supersedes_id IS NOT NULL;

CREATE TABLE assignment_lessons (
    assignment_id UUID PRIMARY KEY REFERENCES assignments(id),
    lesson_id UUID NOT NULL REFERENCES lessons(id)
);
INSERT INTO assignment_lessons(assignment_id, lesson_id)
    SELECT id, lesson_id FROM assignments WHERE lesson_id IS NOT NULL;

-- A movement stores its source and the settlement decision, not a duplicated
-- enrollment, four-way derived kind, or three arithmetically determined deltas.
CREATE TABLE credit_movements (
    id UUID PRIMARY KEY,
    lesson_id UUID REFERENCES lessons(id),
    payment_id UUID UNIQUE REFERENCES payment_records(id),
    settlement_kind TEXT CHECK (settlement_kind IN ('release', 'consume')),
    actor_id UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (payment_id IS NOT NULL AND lesson_id IS NULL AND settlement_kind IS NULL)
        OR (payment_id IS NULL AND lesson_id IS NOT NULL)
    )
);
INSERT INTO credit_movements(id, lesson_id, payment_id, settlement_kind, actor_id, created_at)
    SELECT id, lesson_id, payment_id,
        CASE WHEN kind IN ('release', 'consume') THEN kind ELSE NULL END,
        actor_id, created_at FROM credit_entries;
CREATE UNIQUE INDEX credit_one_reserve_idx_v2 ON credit_movements(lesson_id)
    WHERE payment_id IS NULL AND settlement_kind IS NULL;
CREATE UNIQUE INDEX credit_one_settlement_idx_v2 ON credit_movements(lesson_id)
    WHERE settlement_kind IS NOT NULL;
CREATE INDEX credit_movements_lesson_idx ON credit_movements(lesson_id, created_at, id);
DROP TABLE credit_entries;

ALTER TABLE assessments DROP COLUMN lesson_id, DROP COLUMN supersedes_id, DROP COLUMN correction_reason;
ALTER TABLE assignments DROP COLUMN lesson_id;
ALTER TABLE lesson_notes DROP CONSTRAINT lesson_notes_lesson_id_teacher_id_fkey;
ALTER TABLE lesson_notes ADD FOREIGN KEY (lesson_id) REFERENCES lessons(id);
ALTER TABLE lesson_notes DROP COLUMN teacher_id;
ALTER TABLE submissions DROP COLUMN student_id;

ALTER TABLE lessons DROP COLUMN student_id, DROP COLUMN teacher_id, DROP COLUMN ends_at;
ALTER TABLE lessons ADD FOREIGN KEY (enrollment_id) REFERENCES enrollments(id);
ALTER TABLE lessons ADD FOREIGN KEY (availability_id) REFERENCES teacher_availabilities(id);
ALTER TABLE lessons DROP CONSTRAINT lessons_id_enrollment_id_key;
ALTER TABLE enrollments DROP CONSTRAINT enrollments_id_student_id_key;
ALTER TABLE teacher_availabilities DROP CONSTRAINT teacher_availabilities_id_teacher_id_key;
CREATE INDEX lessons_availability_time_idx ON lessons(availability_id, starts_at, id);

CREATE VIEW lesson_details WITH (security_invoker = true) AS
    SELECT l.id, l.enrollment_id, e.student_id, a.teacher_id, l.availability_id,
        l.starts_at, l.starts_at + INTERVAL '60 minutes' AS ends_at, l.status,
        l.meeting_url, l.cancellation_policy, l.cancellation_reason, l.cancelled_at,
        l.ended_at, l.version, l.created_at
    FROM lessons l JOIN enrollments e ON e.id = l.enrollment_id
    JOIN teacher_availabilities a ON a.id = l.availability_id;

CREATE VIEW credit_entries WITH (security_invoker = true) AS
    SELECT c.id, COALESCE(l.enrollment_id, p.enrollment_id) AS enrollment_id,
        c.lesson_id, c.payment_id,
        CASE WHEN c.payment_id IS NOT NULL THEN 'grant'
            WHEN c.settlement_kind IS NULL THEN 'reserve' ELSE c.settlement_kind END AS kind,
        CASE WHEN c.payment_id IS NOT NULL THEN p.credit_units
            WHEN c.settlement_kind IS NULL THEN -1
            WHEN c.settlement_kind = 'release' THEN 1 ELSE 0 END AS available_delta,
        CASE WHEN c.payment_id IS NOT NULL THEN 0
            WHEN c.settlement_kind IS NULL THEN 1 ELSE -1 END AS reserved_delta,
        CASE WHEN c.settlement_kind = 'consume' THEN 1 ELSE 0 END AS consumed_delta,
        c.actor_id, c.created_at
    FROM credit_movements c LEFT JOIN lessons l ON l.id = c.lesson_id
    LEFT JOIN payment_records p ON p.id = c.payment_id;

CREATE VIEW assessment_details WITH (security_invoker = true) AS
    SELECT a.id, a.enrollment_id, al.lesson_id, a.assessor_id, a.rubric_version,
        a.status, a.assessed_at, a.published_at, ac.supersedes_id,
        ac.reason AS correction_reason, a.comment, a.version, a.created_at
    FROM assessments a LEFT JOIN assessment_lessons al ON al.assessment_id = a.id
    LEFT JOIN assessment_corrections ac ON ac.assessment_id = a.id;

CREATE VIEW assignment_details WITH (security_invoker = true) AS
    SELECT a.id, a.enrollment_id, al.lesson_id, a.teacher_id, a.title,
        a.instructions, a.due_at, a.version, a.created_at
    FROM assignments a LEFT JOIN assignment_lessons al ON al.assignment_id = a.id;

CREATE VIEW submission_details WITH (security_invoker = true) AS
    SELECT s.id, s.assignment_id, e.student_id, s.answer_text, s.answer_url,
        s.submitted_at, s.reviewer_id, s.reviewed_at, s.score, s.feedback, s.version
    FROM submissions s JOIN assignments a ON a.id = s.assignment_id
    JOIN enrollments e ON e.id = a.enrollment_id;

CREATE VIEW lesson_note_details WITH (security_invoker = true) AS
    SELECT n.lesson_id, a.teacher_id, n.summary, n.strengths, n.improvements,
        n.version, n.updated_at
    FROM lesson_notes n JOIN lessons l ON l.id = n.lesson_id
    JOIN teacher_availabilities a ON a.id = l.availability_id;

-- Owner/context identities are immutable; changing a mentor is still allowed.
CREATE FUNCTION guard_enrollment_student() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.student_id IS DISTINCT FROM OLD.student_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Enrollment student is immutable';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER enrollment_student_immutable BEFORE UPDATE OF student_id ON enrollments
    FOR EACH ROW EXECUTE FUNCTION guard_enrollment_student();

CREATE FUNCTION guard_availability_context() RETURNS TRIGGER LANGUAGE plpgsql VOLATILE AS $$
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = '0A000', MESSAGE = 'Availability writes require READ COMMITTED';
    END IF;
    IF NEW.teacher_id IS DISTINCT FROM OLD.teacher_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Availability teacher is immutable';
    END IF;
    IF EXISTS (SELECT 1 FROM lessons l WHERE l.availability_id = OLD.id AND l.status <> 'cancelled'
        AND (l.starts_at < NEW.starts_at OR l.starts_at + INTERVAL '60 minutes' > NEW.ends_at)) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Availability must contain its active lessons';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER availability_context_guard BEFORE UPDATE ON teacher_availabilities
    FOR EACH ROW EXECUTE FUNCTION guard_availability_context();

-- Cross-table schedule invariant. READ COMMITTED + VOLATILE provides a fresh
-- snapshot after waiting for the transaction-scoped participant advisory locks.
-- The guard also applies to direct SQL, not only requests through the API.
CREATE FUNCTION guard_lesson_schedule() RETURNS TRIGGER LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    student UUID;
    teacher UUID;
    window_start TIMESTAMPTZ;
    window_end TIMESTAMPTZ;
    resource TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.enrollment_id IS DISTINCT FROM OLD.enrollment_id
        OR NEW.availability_id IS DISTINCT FROM OLD.availability_id
        OR NEW.starts_at IS DISTINCT FROM OLD.starts_at) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Lesson context and start are immutable';
    END IF;
    IF NEW.status = 'cancelled' THEN RETURN NEW; END IF;
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = '0A000', MESSAGE = 'Schedule writes require READ COMMITTED';
    END IF;
    SELECT student_id INTO STRICT student FROM enrollments WHERE id = NEW.enrollment_id FOR SHARE;
    SELECT teacher_id, starts_at, ends_at INTO STRICT teacher, window_start, window_end
        FROM teacher_availabilities WHERE id = NEW.availability_id FOR SHARE;
    IF NEW.starts_at < window_start OR NEW.starts_at + INTERVAL '60 minutes' > window_end THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Lesson is outside availability';
    END IF;
    FOR resource IN SELECT v FROM unnest(ARRAY['student:' || student::text, 'teacher:' || teacher::text]) AS t(v) ORDER BY v LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(resource, 672911));
    END LOOP;
    IF EXISTS (SELECT 1 FROM lessons l JOIN teacher_availabilities a ON a.id = l.availability_id
        WHERE l.id <> NEW.id AND l.status <> 'cancelled' AND a.teacher_id = teacher
        AND l.starts_at < NEW.starts_at + INTERVAL '60 minutes'
        AND l.starts_at + INTERVAL '60 minutes' > NEW.starts_at) THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', CONSTRAINT = 'lessons_teacher_time_guard',
            TABLE = 'lessons', MESSAGE = 'Teacher schedule overlap';
    END IF;
    IF EXISTS (SELECT 1 FROM lessons l JOIN enrollments e ON e.id = l.enrollment_id
        WHERE l.id <> NEW.id AND l.status <> 'cancelled' AND e.student_id = student
        AND l.starts_at < NEW.starts_at + INTERVAL '60 minutes'
        AND l.starts_at + INTERVAL '60 minutes' > NEW.starts_at) THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', CONSTRAINT = 'lessons_student_time_guard',
            TABLE = 'lessons', MESSAGE = 'Student schedule overlap';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER lesson_schedule_guard BEFORE INSERT OR UPDATE ON lessons
    FOR EACH ROW EXECUTE FUNCTION guard_lesson_schedule();

-- Optional links are separate facts; their enrollment must agree with the owner.
CREATE FUNCTION guard_learning_lesson_link() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    expected UUID;
    actual UUID;
BEGIN
    IF TG_TABLE_NAME = 'assessment_lessons' THEN
        SELECT enrollment_id INTO STRICT expected FROM assessments WHERE id = NEW.assessment_id FOR SHARE;
    ELSE
        SELECT enrollment_id INTO STRICT expected FROM assignments WHERE id = NEW.assignment_id FOR SHARE;
    END IF;
    SELECT enrollment_id INTO STRICT actual FROM lessons WHERE id = NEW.lesson_id;
    IF expected <> actual THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Learning resource and lesson enrollment mismatch';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER assessment_lesson_scope BEFORE INSERT OR UPDATE ON assessment_lessons
    FOR EACH ROW EXECUTE FUNCTION guard_learning_lesson_link();
CREATE TRIGGER assignment_lesson_scope BEFORE INSERT OR UPDATE ON assignment_lessons
    FOR EACH ROW EXECUTE FUNCTION guard_learning_lesson_link();

CREATE FUNCTION guard_assessment_correction() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    parent_enrollment UUID;
    parent_rubric TEXT;
    parent_time TIMESTAMPTZ;
    parent_status TEXT;
    child_enrollment UUID;
    child_rubric TEXT;
    child_time TIMESTAMPTZ;
BEGIN
    SELECT enrollment_id, rubric_version, assessed_at, status
        INTO STRICT parent_enrollment, parent_rubric, parent_time, parent_status
        FROM assessments WHERE id = NEW.supersedes_id FOR SHARE;
    SELECT enrollment_id, rubric_version, assessed_at
        INTO STRICT child_enrollment, child_rubric, child_time
        FROM assessments WHERE id = NEW.assessment_id FOR SHARE;
    IF parent_status <> 'published' OR child_enrollment <> parent_enrollment
        OR child_rubric <> parent_rubric OR child_time <> parent_time THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Correction must retain the published measurement context';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER assessment_correction_scope BEFORE INSERT OR UPDATE ON assessment_corrections
    FOR EACH ROW EXECUTE FUNCTION guard_assessment_correction();

CREATE FUNCTION guard_learning_identity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.enrollment_id IS DISTINCT FROM OLD.enrollment_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Learning resource enrollment is immutable';
    END IF;
    IF TG_TABLE_NAME = 'assessments' THEN
        IF NEW.rubric_version IS DISTINCT FROM OLD.rubric_version
            OR NEW.assessed_at IS DISTINCT FROM OLD.assessed_at THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Assessment measurement context is immutable';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER assignment_identity_guard BEFORE UPDATE ON assignments
    FOR EACH ROW EXECUTE FUNCTION guard_learning_identity();
CREATE TRIGGER assessment_identity_guard BEFORE UPDATE ON assessments
    FOR EACH ROW EXECUTE FUNCTION guard_learning_identity();

-- A confirmed payment is the canonical source of granted units/enrollment.
CREATE FUNCTION guard_confirmed_payment() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status = 'confirmed' AND NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Confirmed payment is immutable';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER confirmed_payment_guard BEFORE UPDATE ON payment_records
    FOR EACH ROW EXECUTE FUNCTION guard_confirmed_payment();

CREATE FUNCTION guard_credit_movement() RETURNS TRIGGER LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    enrollment UUID;
    source_status TEXT;
    available BIGINT;
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = '0A000', MESSAGE = 'Ledger writes require READ COMMITTED';
    END IF;
    IF NEW.payment_id IS NOT NULL THEN
        SELECT enrollment_id, status INTO STRICT enrollment, source_status
            FROM payment_records WHERE id = NEW.payment_id FOR SHARE;
        IF source_status <> 'confirmed' THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Credit grant requires a confirmed payment';
        END IF;
    ELSE
        SELECT enrollment_id, status INTO STRICT enrollment, source_status
            FROM lessons WHERE id = NEW.lesson_id;
        PERFORM id FROM enrollments WHERE id = enrollment FOR UPDATE;
        IF NEW.settlement_kind IS NULL THEN
            SELECT COALESCE(SUM(available_delta), 0) INTO available
                FROM credit_entries WHERE enrollment_id = enrollment;
            IF source_status <> 'scheduled' OR available < 1 THEN
                RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reservation requires a scheduled lesson and available credit';
            END IF;
        ELSIF NOT EXISTS (SELECT 1 FROM credit_movements WHERE lesson_id = NEW.lesson_id
            AND payment_id IS NULL AND settlement_kind IS NULL) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Settlement requires a reservation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER credit_movement_guard BEFORE INSERT ON credit_movements
    FOR EACH ROW EXECUTE FUNCTION guard_credit_movement();

GRANT SELECT ON credit_movements, assessment_lessons, assessment_corrections, assignment_lessons TO app_reader;
GRANT INSERT ON credit_movements, assessment_lessons, assessment_corrections, assignment_lessons TO app_writer;
GRANT SELECT ON lesson_details, credit_entries, assessment_details, assignment_details,
    submission_details, lesson_note_details TO app_reader;
REVOKE ALL ON FUNCTION guard_enrollment_student(), guard_availability_context(), guard_lesson_schedule(),
    guard_learning_lesson_link(), guard_assessment_correction(), guard_learning_identity(),
    guard_confirmed_payment(), guard_credit_movement() FROM PUBLIC;

COMMENT ON TABLE lessons IS '3NF facts: participant identities and the fixed end time are derived by lesson_details.';
COMMENT ON TABLE credit_movements IS '3NF movement source/decision; enrollment, kind and deltas are computed by credit_entries.';
COMMENT ON VIEW credit_entries IS 'Read projection, not a stored ledger table. Writes target append-only credit_movements.';
