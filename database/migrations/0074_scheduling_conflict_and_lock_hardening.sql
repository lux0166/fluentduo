-- Scheduling conflict and advisory lock hardening:
-- 1) Unified sorted user:<id> advisory locks across both DB triggers and application repositories.
-- 2) Cross-role (student <-> teacher) schedule overlap guards and substitute self-matching guard.
-- 3) Ignore substitute-reassigned lessons when shrinking availability windows.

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
    lock_keys := ARRAY['user:' || student::text, 'user:' || teacher::text];
    IF avail_teacher <> teacher THEN
        lock_keys := array_append(lock_keys, 'user:' || avail_teacher::text);
    END IF;
    FOR resource IN SELECT DISTINCT v FROM unnest(lock_keys) AS t(v) ORDER BY v LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(resource, 672911));
    END LOOP;
    IF EXISTS (
        SELECT 1
        FROM lessons l
        JOIN teacher_availabilities a ON a.id = l.availability_id
        JOIN enrollments e ON e.id = l.enrollment_id
        WHERE l.id <> NEW.id
          AND l.status <> 'cancelled'
          AND (COALESCE(l.substitute_teacher_id, a.teacher_id) = teacher OR e.student_id = teacher)
          AND l.starts_at < NEW.starts_at + (NEW.duration_minutes * INTERVAL '1 minute')
          AND l.starts_at + (l.duration_minutes * INTERVAL '1 minute') > NEW.starts_at
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', CONSTRAINT = 'lessons_teacher_time_guard',
            TABLE = 'lessons', MESSAGE = 'Teacher schedule overlap';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM lessons l
        JOIN teacher_availabilities a ON a.id = l.availability_id
        JOIN enrollments e ON e.id = l.enrollment_id
        WHERE l.id <> NEW.id
          AND l.status <> 'cancelled'
          AND (e.student_id = student OR COALESCE(l.substitute_teacher_id, a.teacher_id) = student)
          AND l.starts_at < NEW.starts_at + (NEW.duration_minutes * INTERVAL '1 minute')
          AND l.starts_at + (l.duration_minutes * INTERVAL '1 minute') > NEW.starts_at
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', CONSTRAINT = 'lessons_student_time_guard',
            TABLE = 'lessons', MESSAGE = 'Student schedule overlap';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION guard_availability_context() RETURNS TRIGGER
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public AS $$
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = '0A000', MESSAGE = 'Availability writes require READ COMMITTED';
    END IF;
    IF NEW.teacher_id IS DISTINCT FROM OLD.teacher_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Availability teacher is immutable';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM lessons l
        WHERE l.availability_id = OLD.id
          AND l.status <> 'cancelled'
          AND l.substitute_teacher_id IS NULL
          AND (l.starts_at < NEW.starts_at OR l.starts_at + (l.duration_minutes * INTERVAL '1 minute') > NEW.ends_at)
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Availability must contain its active lessons';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION guard_lesson_schedule(), guard_availability_context() FROM PUBLIC;
