CREATE TABLE lesson_reschedules (
    lesson_id UUID PRIMARY KEY REFERENCES lessons(id),
    previous_lesson_id UUID NOT NULL UNIQUE REFERENCES lessons(id),
    chain_depth SMALLINT NOT NULL CHECK (chain_depth >= 1),
    reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
    actor_id UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (lesson_id <> previous_lesson_id)
);

CREATE FUNCTION guard_lesson_reschedule() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    prev_lesson RECORD;
    new_lesson RECORD;
    prev_depth SMALLINT;
BEGIN
    SELECT id, enrollment_id, status, cancellation_policy, lesson_kind
        INTO STRICT prev_lesson
        FROM lessons WHERE id = NEW.previous_lesson_id FOR SHARE;
    SELECT id, enrollment_id, status, lesson_kind
        INTO STRICT new_lesson
        FROM lessons WHERE id = NEW.lesson_id FOR SHARE;
    IF prev_lesson.enrollment_id <> new_lesson.enrollment_id
        OR prev_lesson.status <> 'cancelled'
        OR prev_lesson.cancellation_policy <> 'refundable'
        OR new_lesson.status <> 'scheduled'
        OR prev_lesson.lesson_kind <> new_lesson.lesson_kind THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Reschedule requires same enrollment, refundable cancelled predecessor, scheduled successor, and matching lesson_kind';
    END IF;
    SELECT chain_depth INTO prev_depth
        FROM lesson_reschedules WHERE lesson_id = NEW.previous_lesson_id;
    IF NEW.chain_depth <> COALESCE(prev_depth, 0) + 1 THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Reschedule chain_depth must equal predecessor depth + 1';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER lesson_reschedule_guard
    BEFORE INSERT ON lesson_reschedules
    FOR EACH ROW EXECUTE FUNCTION guard_lesson_reschedule();

CREATE TABLE booking_series (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    local_time TEXT NOT NULL CHECK (local_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    weeks_requested SMALLINT NOT NULL CHECK (weeks_requested BETWEEN 2 AND 4),
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX booking_series_enrollment_idx
    ON booking_series(enrollment_id, created_at DESC, id DESC);

CREATE TABLE lesson_series_items (
    lesson_id UUID PRIMARY KEY REFERENCES lessons(id),
    series_id UUID NOT NULL REFERENCES booking_series(id),
    week_index SMALLINT NOT NULL CHECK (week_index BETWEEN 1 AND 4),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (series_id, week_index)
);
CREATE INDEX lesson_series_items_series_idx
    ON lesson_series_items(series_id, week_index);

CREATE FUNCTION guard_lesson_series_item() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    s RECORD;
    l RECORD;
    l_teacher UUID;
BEGIN
    SELECT id, enrollment_id, teacher_id, weeks_requested INTO STRICT s
        FROM booking_series WHERE id = NEW.series_id;
    SELECT id, enrollment_id, availability_id, lesson_kind INTO STRICT l
        FROM lessons WHERE id = NEW.lesson_id FOR SHARE;
    SELECT teacher_id INTO STRICT l_teacher
        FROM teacher_availabilities WHERE id = l.availability_id;
    IF l.enrollment_id <> s.enrollment_id
        OR l_teacher <> s.teacher_id
        OR NEW.week_index > s.weeks_requested
        OR l.lesson_kind <> 'regular' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Series item must match series enrollment, teacher, weeks_requested, and regular lesson_kind';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER lesson_series_item_guard
    BEFORE INSERT ON lesson_series_items
    FOR EACH ROW EXECUTE FUNCTION guard_lesson_series_item();

REVOKE ALL ON FUNCTION guard_lesson_reschedule(), guard_lesson_series_item() FROM PUBLIC;

GRANT SELECT ON lesson_reschedules, booking_series, lesson_series_items TO app_reader;
GRANT INSERT ON lesson_reschedules, booking_series, lesson_series_items TO app_writer;

CREATE OR REPLACE VIEW lesson_details WITH (security_invoker = true) AS
    SELECT l.id, l.enrollment_id, e.student_id, a.teacher_id, l.availability_id,
        l.starts_at, l.starts_at + INTERVAL '60 minutes' AS ends_at, l.status,
        l.meeting_url, l.cancellation_policy, l.cancellation_reason, l.cancelled_at,
        l.ended_at, l.version, l.created_at, l.lesson_kind,
        lr.previous_lesson_id AS rescheduled_from_id,
        COALESCE(lr.chain_depth, 0)::integer AS reschedule_count,
        lsi.series_id
    FROM lessons l
    JOIN enrollments e ON e.id = l.enrollment_id
    JOIN teacher_availabilities a ON a.id = l.availability_id
    LEFT JOIN lesson_reschedules lr ON lr.lesson_id = l.id
    LEFT JOIN lesson_series_items lsi ON lsi.lesson_id = l.id;

GRANT SELECT ON lesson_details TO app_reader;
