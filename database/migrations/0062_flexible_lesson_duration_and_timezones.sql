-- F10 (S6-T01): Flexible lesson durations (25/30/45/50/60/90 minutes) replacing hardcoded 60-minute SQL assumptions.

ALTER TABLE lessons
    ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 60
        CHECK (duration_minutes IN (25, 30, 45, 50, 60, 90));

CREATE OR REPLACE VIEW lesson_details WITH (security_invoker = true) AS
    SELECT l.id, l.enrollment_id, e.student_id, a.teacher_id, l.availability_id,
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

CREATE OR REPLACE FUNCTION guard_availability_context() RETURNS TRIGGER
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public AS $$
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = '0A000', MESSAGE = 'Availability writes require READ COMMITTED';
    END IF;
    IF NEW.teacher_id IS DISTINCT FROM OLD.teacher_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Availability teacher is immutable';
    END IF;
    IF EXISTS (SELECT 1 FROM lessons l WHERE l.availability_id = OLD.id AND l.status <> 'cancelled'
        AND (l.starts_at < NEW.starts_at OR l.starts_at + (l.duration_minutes * INTERVAL '1 minute') > NEW.ends_at)) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Availability must contain its active lessons';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION guard_lesson_schedule() RETURNS TRIGGER
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public AS $$
DECLARE
    student UUID;
    teacher UUID;
    window_start TIMESTAMPTZ;
    window_end TIMESTAMPTZ;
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
    SELECT teacher_id, starts_at, ends_at INTO STRICT teacher, window_start, window_end
        FROM teacher_availabilities WHERE id = NEW.availability_id FOR SHARE;
    IF NEW.starts_at < window_start OR NEW.starts_at + (NEW.duration_minutes * INTERVAL '1 minute') > window_end THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Lesson is outside availability';
    END IF;
    FOR resource IN SELECT v FROM unnest(ARRAY['student:' || student::text, 'teacher:' || teacher::text]) AS t(v) ORDER BY v LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(resource, 672911));
    END LOOP;
    IF EXISTS (SELECT 1 FROM lessons l JOIN teacher_availabilities a ON a.id = l.availability_id
        WHERE l.id <> NEW.id AND l.status <> 'cancelled' AND a.teacher_id = teacher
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

REVOKE ALL ON FUNCTION guard_availability_context(), guard_lesson_schedule() FROM PUBLIC;
