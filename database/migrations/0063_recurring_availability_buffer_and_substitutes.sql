-- F10 (S6-T03 & S6-T04): Recurring availability rules, teacher buffer/daily cap, and substitute teacher requests.

ALTER TABLE teacher_profiles
    ADD COLUMN IF NOT EXISTS buffer_minutes INTEGER NOT NULL DEFAULT 0
        CHECK (buffer_minutes BETWEEN 0 AND 30),
    ADD COLUMN IF NOT EXISTS max_lessons_per_day INTEGER NULL
        CHECK (max_lessons_per_day BETWEEN 1 AND 20);

CREATE TABLE teacher_availability_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    local_start TIME NOT NULL,
    local_end TIME NOT NULL,
    timezone TEXT NOT NULL CHECK (length(btrim(timezone)) BETWEEN 1 AND 100),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    effective_from DATE NOT NULL,
    effective_until DATE NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (local_end > local_start),
    CHECK (effective_until IS NULL OR effective_until >= effective_from)
);

CREATE INDEX teacher_availability_rules_teacher_active_idx
    ON teacher_availability_rules(teacher_id, active, weekday, local_start);

GRANT SELECT ON teacher_availability_rules TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON teacher_availability_rules TO app_writer;

ALTER TABLE lessons
    ADD COLUMN IF NOT EXISTS substitute_teacher_id UUID NULL REFERENCES teacher_profiles(user_id);

CREATE OR REPLACE VIEW lesson_details WITH (security_invoker = true) AS
    SELECT l.id, l.enrollment_id, e.student_id,
        COALESCE(l.substitute_teacher_id, a.teacher_id) AS teacher_id,
        l.availability_id,
        l.starts_at, (l.starts_at + (l.duration_minutes * INTERVAL '1 minute')) AS ends_at, l.status,
        l.meeting_url, l.cancellation_policy, l.cancellation_reason, l.cancelled_at,
        l.ended_at, l.version, l.created_at, l.lesson_kind,
        lr.previous_lesson_id AS rescheduled_from_id,
        COALESCE(lr.chain_depth, 0)::integer AS reschedule_count,
        lsi.series_id,
        l.cancelled_by,
        l.duration_minutes
    FROM lessons l
    JOIN enrollments e ON e.id = l.enrollment_id
    JOIN teacher_availabilities a ON a.id = l.availability_id
    LEFT JOIN lesson_reschedules lr ON lr.lesson_id = l.id
    LEFT JOIN lesson_series_items lsi ON lsi.lesson_id = l.id;

GRANT SELECT ON lesson_details TO app_reader;

CREATE OR REPLACE FUNCTION guard_lesson_schedule() RETURNS TRIGGER
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public AS $$
DECLARE
    student UUID;
    avail_teacher UUID;
    teacher UUID;
    window_start TIMESTAMPTZ;
    window_end TIMESTAMPTZ;
    lock_keys TEXT[];
    resource TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.enrollment_id IS DISTINCT FROM OLD.enrollment_id
        OR NEW.availability_id IS DISTINCT FROM OLD.availability_id
        OR NEW.starts_at IS DISTINCT FROM OLD.starts_at
        OR NEW.duration_minutes IS DISTINCT FROM OLD.duration_minutes) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Lesson context and start are immutable';
    END IF;
    IF NEW.status = 'cancelled' THEN RETURN NEW; END IF;
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = '0A000', MESSAGE = 'Schedule writes require READ COMMITTED';
    END IF;
    SELECT student_id INTO STRICT student FROM enrollments WHERE id = NEW.enrollment_id FOR SHARE;
    SELECT teacher_id, starts_at, ends_at INTO STRICT avail_teacher, window_start, window_end
        FROM teacher_availabilities WHERE id = NEW.availability_id FOR SHARE;
    teacher := COALESCE(NEW.substitute_teacher_id, avail_teacher);
    IF NEW.substitute_teacher_id IS NOT NULL AND NEW.substitute_teacher_id = student THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Lesson student and teacher cannot match';
    END IF;
    IF NEW.substitute_teacher_id IS NULL THEN
        IF NEW.starts_at < window_start OR NEW.starts_at + (NEW.duration_minutes * INTERVAL '1 minute') > window_end THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Lesson is outside availability';
        END IF;
    END IF;
    lock_keys := ARRAY['student:' || student::text, 'teacher:' || teacher::text];
    IF avail_teacher <> teacher THEN
        lock_keys := array_append(lock_keys, 'teacher:' || avail_teacher::text);
    END IF;
    FOR resource IN SELECT DISTINCT v FROM unnest(lock_keys) AS t(v) ORDER BY v LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(resource, 672911));
    END LOOP;
    IF EXISTS (SELECT 1 FROM lessons l JOIN teacher_availabilities a ON a.id = l.availability_id
        WHERE l.id <> NEW.id AND l.status <> 'cancelled'
        AND COALESCE(l.substitute_teacher_id, a.teacher_id) = teacher
        AND l.starts_at < NEW.starts_at + (NEW.duration_minutes * INTERVAL '1 minute')
        AND l.starts_at + (l.duration_minutes * INTERVAL '1 minute') > NEW.starts_at) THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', CONSTRAINT = 'lessons_teacher_time_guard',
            TABLE = 'lessons', MESSAGE = 'Teacher schedule overlap';
    END IF;
    IF EXISTS (SELECT 1 FROM lessons l JOIN enrollments e ON e.id = l.enrollment_id
        WHERE l.id <> NEW.id AND l.status <> 'cancelled' AND e.student_id = student
        AND l.starts_at < NEW.starts_at + (NEW.duration_minutes * INTERVAL '1 minute')
        AND l.starts_at + (l.duration_minutes * INTERVAL '1 minute') > NEW.starts_at) THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', CONSTRAINT = 'lessons_student_time_guard',
            TABLE = 'lessons', MESSAGE = 'Student schedule overlap';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION guard_lesson_schedule() FROM PUBLIC;

CREATE TABLE lesson_substitute_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id UUID NOT NULL REFERENCES lessons(id),
    requested_by_teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    candidate_teacher_id UUID NULL REFERENCES teacher_profiles(user_id),
    reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'accepted_by_teacher', 'approved', 'rejected', 'cancelled')),
    review_note TEXT NULL,
    approved_by UUID NULL REFERENCES users(id),
    reviewed_at TIMESTAMPTZ NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (candidate_teacher_id IS NULL OR candidate_teacher_id <> requested_by_teacher_id),
    CHECK (
        (status IN ('approved', 'rejected') AND approved_by IS NOT NULL AND reviewed_at IS NOT NULL)
        OR (status IN ('open', 'accepted_by_teacher', 'cancelled') AND approved_by IS NULL AND reviewed_at IS NULL)
    ),
    CHECK (
        (status = 'open' AND candidate_teacher_id IS NULL)
        OR (status = 'accepted_by_teacher' AND candidate_teacher_id IS NOT NULL)
        OR (status = 'approved' AND candidate_teacher_id IS NOT NULL)
        OR (status IN ('rejected', 'cancelled'))
    )
);

CREATE UNIQUE INDEX lesson_substitute_requests_active_lesson_idx
    ON lesson_substitute_requests(lesson_id)
    WHERE status IN ('open', 'accepted_by_teacher');

CREATE INDEX lesson_substitute_requests_status_created_idx
    ON lesson_substitute_requests(status, created_at DESC, id DESC);

GRANT SELECT ON lesson_substitute_requests TO app_reader;
GRANT SELECT, INSERT, UPDATE ON lesson_substitute_requests TO app_writer;
