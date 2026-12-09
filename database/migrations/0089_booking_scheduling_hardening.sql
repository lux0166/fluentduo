-- Sprint 1: Booking & Scheduling Hardening, Soft-Delete Availabilities,
-- Availability Exceptions, Flexible 12-Week Series, Pause Tracking,
-- Student Calendar Subscription Feed Tokens, and Teacher Handoff Notes.

-- 1. Teacher availability exceptions (block-day & deleted recurring windows)
CREATE TABLE IF NOT EXISTS teacher_availability_exceptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id) ON DELETE CASCADE,
    blocked_date DATE NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    reason TEXT NULL CHECK (reason IS NULL OR char_length(reason) <= 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS teacher_availability_exceptions_teacher_range_idx
    ON teacher_availability_exceptions(teacher_id, starts_at, ends_at);

CREATE INDEX IF NOT EXISTS teacher_availability_exceptions_teacher_date_idx
    ON teacher_availability_exceptions(teacher_id, blocked_date)
    WHERE blocked_date IS NOT NULL;

GRANT SELECT ON teacher_availability_exceptions TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON teacher_availability_exceptions TO app_writer;

-- 2. Soft-delete support on teacher_availabilities so cancelled lessons never poison delete/block-day
ALTER TABLE teacher_availabilities
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

DO $$
DECLARE
    con_name TEXT;
BEGIN
    FOR con_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = 'teacher_availabilities'
          AND c.contype = 'x'
          AND pg_get_constraintdef(c.oid) NOT ILIKE '%deleted_at IS NULL%'
    LOOP
        EXECUTE format('ALTER TABLE teacher_availabilities DROP CONSTRAINT %I', con_name);
    END LOOP;
END;
$$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = 'teacher_availabilities'
          AND c.conname = 'teacher_availabilities_active_no_overlap_excl'
    ) THEN
        ALTER TABLE teacher_availabilities
            ADD CONSTRAINT teacher_availabilities_active_no_overlap_excl
            EXCLUDE USING GIST (
                teacher_id WITH =,
                TSTZRANGE(starts_at, ends_at, '[)') WITH &&
            ) WHERE (deleted_at IS NULL);
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS teacher_availabilities_active_teacher_time_idx
    ON teacher_availabilities(teacher_id, starts_at, ends_at)
    WHERE deleted_at IS NULL;

-- 3. Update guard_availability_context() for soft-delete safety
CREATE OR REPLACE FUNCTION guard_availability_context() RETURNS TRIGGER
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public AS $$
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = '0A000', MESSAGE = 'Availability writes require READ COMMITTED';
    END IF;
    IF NEW.teacher_id IS DISTINCT FROM OLD.teacher_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Availability teacher is immutable';
    END IF;
    IF NEW.deleted_at IS NOT NULL THEN
        IF EXISTS (
            SELECT 1 FROM lessons l
            WHERE l.availability_id = OLD.id
              AND l.status <> 'cancelled'
        ) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Availability with active lessons cannot be deleted';
        END IF;
        RETURN NEW;
    END IF;
    IF EXISTS (
        SELECT 1 FROM lessons l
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

-- 4. Update guard_lesson_schedule() to block self-booking (both primary & substitute) and soft-deleted windows
CREATE OR REPLACE FUNCTION guard_lesson_schedule() RETURNS TRIGGER
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public AS $$
DECLARE
    student UUID;
    avail_teacher UUID;
    avail_deleted_at TIMESTAMPTZ;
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
    SELECT teacher_id, starts_at, ends_at, deleted_at
        INTO STRICT avail_teacher, window_start, window_end, avail_deleted_at
        FROM teacher_availabilities WHERE id = NEW.availability_id FOR SHARE;
    IF TG_OP = 'INSERT' AND avail_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Availability has been deleted';
    END IF;
    teacher := COALESCE(NEW.substitute_teacher_id, avail_teacher);
    IF teacher = student OR avail_teacher = student THEN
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

REVOKE ALL ON FUNCTION guard_availability_context(), guard_lesson_schedule() FROM PUBLIC;

-- 5. Relax booking_series & lesson_series_items to support up to 12 weeks and multi-day series
ALTER TABLE booking_series
    ADD COLUMN IF NOT EXISTS items_per_week SMALLINT NOT NULL DEFAULT 1
        CHECK (items_per_week BETWEEN 1 AND 7),
    ADD COLUMN IF NOT EXISTS weekdays SMALLINT[] NULL;

DO $$
DECLARE
    con_name TEXT;
BEGIN
    FOR con_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = 'booking_series'
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%weeks_requested%'
    LOOP
        EXECUTE format('ALTER TABLE booking_series DROP CONSTRAINT %I', con_name);
    END LOOP;
END;
$$;

ALTER TABLE booking_series
    ADD CONSTRAINT booking_series_weeks_requested_check
        CHECK (weeks_requested BETWEEN 2 AND 12);

DO $$
DECLARE
    con_name TEXT;
BEGIN
    FOR con_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = 'lesson_series_items'
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%week_index%'
    LOOP
        EXECUTE format('ALTER TABLE lesson_series_items DROP CONSTRAINT %I', con_name);
    END LOOP;
END;
$$;

ALTER TABLE lesson_series_items
    ADD CONSTRAINT lesson_series_items_week_index_check
        CHECK (week_index BETWEEN 1 AND 84);

CREATE OR REPLACE FUNCTION guard_lesson_series_item() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
    s RECORD;
    l RECORD;
    l_teacher UUID;
BEGIN
    SELECT id, enrollment_id, teacher_id, weeks_requested, items_per_week INTO STRICT s
        FROM booking_series WHERE id = NEW.series_id;
    SELECT id, enrollment_id, availability_id, lesson_kind INTO STRICT l
        FROM lessons WHERE id = NEW.lesson_id FOR SHARE;
    SELECT teacher_id INTO STRICT l_teacher
        FROM teacher_availabilities WHERE id = l.availability_id;
    IF l.enrollment_id <> s.enrollment_id
        OR l_teacher <> s.teacher_id
        OR NEW.week_index > (s.weeks_requested * s.items_per_week)
        OR l.lesson_kind <> 'regular' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Series item must match series enrollment, teacher, weeks_requested, and regular lesson_kind';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION guard_lesson_series_item() FROM PUBLIC;

-- 6. Enrollment pause tracking (for credit expiry extension & pause_until auto-resume) and mentor handoff history
ALTER TABLE enrollments
    ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS pause_until DATE NULL;

CREATE INDEX IF NOT EXISTS enrollments_paused_until_idx
    ON enrollments(pause_until)
    WHERE status = 'paused' AND pause_until IS NOT NULL;

ALTER TABLE enrollment_change_requests
    ADD COLUMN IF NOT EXISTS previous_mentor_id UUID NULL REFERENCES users(id);

CREATE INDEX IF NOT EXISTS enrollment_change_requests_prev_mentor_idx
    ON enrollment_change_requests(enrollment_id, previous_mentor_id)
    WHERE previous_mentor_id IS NOT NULL;

-- 7. Student subscribable calendar feed tokens (webcal:// .ics)
CREATE TABLE IF NOT EXISTS student_calendar_tokens (
    student_id UUID PRIMARY KEY REFERENCES student_profiles(user_id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    encrypted_token TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    rotated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_accessed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS student_calendar_tokens_hash_idx
    ON student_calendar_tokens(token_hash);

GRANT SELECT ON student_calendar_tokens TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON student_calendar_tokens TO app_writer;

-- 8. Structured Teacher Handoff Notes (mentor change & substitute teacher continuity)
CREATE TABLE IF NOT EXISTS enrollment_handoff_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id),
    from_teacher_id UUID NULL REFERENCES users(id),
    to_teacher_id UUID NULL REFERENCES users(id),
    handoff_kind TEXT NOT NULL DEFAULT 'mentor_change'
        CHECK (handoff_kind IN ('mentor_change', 'substitute', 'general')),
    summary TEXT NOT NULL CHECK (char_length(btrim(summary)) BETWEEN 1 AND 4000),
    learner_profile TEXT NULL CHECK (learner_profile IS NULL OR char_length(learner_profile) <= 2000),
    strengths TEXT NULL CHECK (strengths IS NULL OR char_length(strengths) <= 2000),
    recurring_errors TEXT NULL CHECK (recurring_errors IS NULL OR char_length(recurring_errors) <= 2000),
    curriculum_position TEXT NULL CHECK (curriculum_position IS NULL OR char_length(curriculum_position) <= 1000),
    next_lesson_recommendations TEXT NULL CHECK (next_lesson_recommendations IS NULL OR char_length(next_lesson_recommendations) <= 2000),
    preferred_topics TEXT NULL CHECK (preferred_topics IS NULL OR char_length(preferred_topics) <= 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS enrollment_handoff_notes_enrollment_idx
    ON enrollment_handoff_notes(enrollment_id, created_at DESC, id DESC);

GRANT SELECT ON enrollment_handoff_notes TO app_reader;
GRANT SELECT, INSERT ON enrollment_handoff_notes TO app_writer;
