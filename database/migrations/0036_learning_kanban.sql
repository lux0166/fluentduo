CREATE TABLE learning_kanban_cards (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    student_id UUID NOT NULL REFERENCES student_profiles(user_id),
    origin TEXT NOT NULL CHECK (origin IN ('roadmap', 'teacher', 'ai', 'personal')),
    source_ref_type TEXT CHECK (source_ref_type IN ('plan_item', 'assignment', 'ai_recommendation', 'fsrs_due')),
    source_ref_id TEXT CHECK (source_ref_id IS NULL OR length(btrim(source_ref_id)) BETWEEN 1 AND 160),
    column_status TEXT NOT NULL DEFAULT 'todo' CHECK (column_status IN ('todo', 'in_progress', 'in_review', 'done')),
    position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
    skill TEXT CHECK (skill IN ('listening', 'speaking', 'reading', 'writing')),
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
    due_date DATE,
    linked_plan_item_id UUID REFERENCES learning_plan_items(id) ON DELETE SET NULL,
    archived_at TIMESTAMPTZ,
    dismissed_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (origin = 'personal' AND source_ref_type IS NULL AND source_ref_id IS NULL AND dismissed_at IS NULL)
        OR (origin = 'roadmap' AND source_ref_type = 'plan_item' AND source_ref_id IS NOT NULL AND dismissed_at IS NULL)
        OR (origin = 'teacher' AND source_ref_type = 'assignment' AND source_ref_id IS NOT NULL AND dismissed_at IS NULL)
        OR (origin = 'ai' AND source_ref_type IN ('ai_recommendation', 'fsrs_due') AND source_ref_id IS NOT NULL)
    )
);

CREATE TABLE learning_kanban_subtasks (
    id UUID PRIMARY KEY,
    card_id UUID NOT NULL REFERENCES learning_kanban_cards(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    is_done BOOLEAN NOT NULL DEFAULT FALSE,
    position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX learning_kanban_cards_source_uidx
    ON learning_kanban_cards(enrollment_id, origin, source_ref_type, source_ref_id)
    WHERE source_ref_id IS NOT NULL;

CREATE INDEX learning_kanban_cards_board_idx
    ON learning_kanban_cards(enrollment_id, archived_at, column_status, position, id);

CREATE INDEX learning_kanban_subtasks_card_idx
    ON learning_kanban_subtasks(card_id, position, id);

CREATE FUNCTION guard_learning_kanban_card() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_enrollment_student UUID;
BEGIN
    SELECT e.student_id INTO STRICT v_enrollment_student
        FROM enrollments e
        WHERE e.id = NEW.enrollment_id
        FOR SHARE;

    IF NEW.student_id IS DISTINCT FROM v_enrollment_student THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Kanban card student_id must match enrollment student_id';
    END IF;

    IF NEW.linked_plan_item_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM learning_plan_items i
            JOIN learning_plans p ON p.id = i.plan_id
            WHERE i.id = NEW.linked_plan_item_id
              AND p.enrollment_id = NEW.enrollment_id
              AND p.published_at IS NOT NULL
        ) THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Linked plan item must belong to a published plan of the same enrollment';
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF (
            NEW.id,
            NEW.enrollment_id,
            NEW.student_id,
            NEW.origin,
            NEW.source_ref_type,
            NEW.source_ref_id,
            NEW.created_at
        ) IS DISTINCT FROM (
            OLD.id,
            OLD.enrollment_id,
            OLD.student_id,
            OLD.origin,
            OLD.source_ref_type,
            OLD.source_ref_id,
            OLD.created_at
        ) THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Kanban card identity and origin fields are immutable';
        END IF;

        IF (
            NEW.column_status,
            NEW.title,
            NEW.notes,
            NEW.skill,
            NEW.priority,
            NEW.due_date,
            NEW.linked_plan_item_id,
            NEW.archived_at,
            NEW.dismissed_at,
            NEW.updated_at
        ) IS DISTINCT FROM (
            OLD.column_status,
            OLD.title,
            OLD.notes,
            OLD.skill,
            OLD.priority,
            OLD.due_date,
            OLD.linked_plan_item_id,
            OLD.archived_at,
            OLD.dismissed_at,
            OLD.updated_at
        ) THEN
            IF NEW.version <> OLD.version + 1 THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Kanban card version must increment sequentially when fields change';
            END IF;
        ELSIF NEW.version IS DISTINCT FROM OLD.version AND NEW.version <> OLD.version + 1 THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Invalid Kanban card version transition';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER learning_kanban_cards_guard
    BEFORE INSERT OR UPDATE ON learning_kanban_cards
    FOR EACH ROW EXECUTE FUNCTION guard_learning_kanban_card();

-- Backfill published roadmap cards for existing ready/flexible enrollments
INSERT INTO learning_kanban_cards (
    id,
    enrollment_id,
    student_id,
    origin,
    source_ref_type,
    source_ref_id,
    column_status,
    position,
    title,
    notes,
    skill,
    priority,
    due_date,
    linked_plan_item_id,
    created_at,
    updated_at
)
SELECT
    gen_random_uuid(),
    p.enrollment_id,
    e.student_id,
    'roadmap',
    'plan_item',
    i.id::text,
    CASE COALESCE(sp.status, 'not_started')
        WHEN 'completed' THEN 'done'
        WHEN 'in_progress' THEN 'in_progress'
        ELSE 'todo'
    END,
    i.sequence_no * 1024,
    LEFT(BTRIM(i.objective), 200),
    '',
    i.skill,
    'normal',
    i.target_date,
    i.id,
    COALESCE(p.published_at, CURRENT_TIMESTAMP),
    CURRENT_TIMESTAMP
FROM learning_plan_items i
JOIN learning_plans p ON p.id = i.plan_id
JOIN enrollments e ON e.id = p.enrollment_id
LEFT JOIN learning_stage_progress sp ON sp.item_id = i.id
WHERE p.status = 'published'
  AND (
      e.onboarding_policy_snapshot = 'flexible'
      OR EXISTS (
          SELECT 1
          FROM assessment_details a
          WHERE a.enrollment_id = e.id
            AND a.status = 'published'
            AND NOT EXISTS (
                SELECT 1
                FROM assessment_details r
                WHERE r.supersedes_id = a.id
                  AND r.status = 'published'
            )
      )
  )
ON CONFLICT (enrollment_id, origin, source_ref_type, source_ref_id)
    WHERE source_ref_id IS NOT NULL DO NOTHING;

-- Backfill teacher assignment cards for existing assignments
INSERT INTO learning_kanban_cards (
    id,
    enrollment_id,
    student_id,
    origin,
    source_ref_type,
    source_ref_id,
    column_status,
    position,
    title,
    notes,
    skill,
    priority,
    due_date,
    linked_plan_item_id,
    created_at,
    updated_at
)
SELECT
    gen_random_uuid(),
    a.enrollment_id,
    e.student_id,
    'teacher',
    'assignment',
    a.id::text,
    CASE
        WHEN s.id IS NULL THEN 'todo'
        WHEN s.revision_request_id IS NOT NULL THEN 'in_progress'
        WHEN s.reviewed_at IS NOT NULL THEN 'done'
        ELSE 'in_review'
    END,
    ROW_NUMBER() OVER (PARTITION BY a.enrollment_id ORDER BY a.due_at ASC, a.id ASC) * 1024,
    LEFT(BTRIM(a.title), 200),
    '',
    COALESCE(
        a.focus_skill,
        (
            SELECT CASE WHEN COUNT(DISTINCT i.skill) = 1 THEN MIN(i.skill) ELSE NULL END
            FROM assignment_learning_goals g
            JOIN learning_plan_items i ON i.id = g.item_id
            WHERE g.assignment_id = a.id
        )
    ),
    'high',
    (a.due_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
    NULL,
    a.created_at,
    CURRENT_TIMESTAMP
FROM assignments a
JOIN enrollments e ON e.id = a.enrollment_id
LEFT JOIN submission_details s ON s.assignment_id = a.id
ON CONFLICT (enrollment_id, origin, source_ref_type, source_ref_id)
    WHERE source_ref_id IS NOT NULL DO NOTHING;

GRANT SELECT ON learning_kanban_cards, learning_kanban_subtasks TO app_reader;
GRANT INSERT, UPDATE, DELETE ON learning_kanban_cards, learning_kanban_subtasks TO app_writer;
REVOKE ALL ON FUNCTION guard_learning_kanban_card() FROM PUBLIC;
