-- Learner daily study goal, extensible vocabulary notebook cards, and append-only review recall logs.

-- ============================================================================
-- 1. Student Weekly Self-Study Goal
-- ============================================================================

ALTER TABLE student_profiles
    ADD COLUMN weekly_study_goal_days INTEGER NOT NULL DEFAULT 4
        CHECK (weekly_study_goal_days BETWEEN 1 AND 7);

-- ============================================================================
-- 2. Learner-Saved Vocabulary Cards, Versioning & Goal Association
-- ============================================================================

ALTER TABLE ai_practice_review_cards
    DROP CONSTRAINT ai_practice_review_cards_source_type_check,
    ADD CONSTRAINT ai_practice_review_cards_source_type_check
        CHECK (source_type IN ('lesson_error', 'lesson_takeaway', 'ai_practice_error', 'learner_saved')),
    ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    ADD COLUMN learning_plan_item_id UUID REFERENCES learning_plan_items(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX ai_practice_review_cards_learner_front_uidx
    ON ai_practice_review_cards (
        enrollment_id,
        LOWER(REGEXP_REPLACE(BTRIM(prompt_front), '\s+', ' ', 'g'))
    )
    WHERE source_type = 'learner_saved';

CREATE INDEX ai_practice_review_cards_goal_idx
    ON ai_practice_review_cards (enrollment_id, learning_plan_item_id, status)
    WHERE learning_plan_item_id IS NOT NULL;

UPDATE ai_practice_review_cards c
SET learning_plan_item_id = lg.item_id
FROM lesson_error_items ei
JOIN lessons l ON l.id = ei.lesson_id
JOIN LATERAL (
    SELECT llg.item_id
    FROM lesson_learning_goals llg
    JOIN learning_plan_items lpi ON lpi.id = llg.item_id
    JOIN learning_plans lp ON lp.id = lpi.plan_id
    WHERE llg.lesson_id = l.id
      AND lp.enrollment_id = l.enrollment_id
    ORDER BY (lp.status = 'published') DESC, lp.revision DESC, lpi.sequence_no ASC
    LIMIT 1
) lg ON TRUE
WHERE c.source_type = 'lesson_error'
  AND c.source_id = ei.id
  AND l.enrollment_id = c.enrollment_id
  AND c.learning_plan_item_id IS NULL;

UPDATE ai_practice_review_cards c
SET learning_plan_item_id = lg.item_id
FROM lesson_takeaways lt
JOIN lessons l ON l.id = lt.lesson_id
JOIN LATERAL (
    SELECT llg.item_id
    FROM lesson_learning_goals llg
    JOIN learning_plan_items lpi ON lpi.id = llg.item_id
    JOIN learning_plans lp ON lp.id = lpi.plan_id
    WHERE llg.lesson_id = l.id
      AND lp.enrollment_id = l.enrollment_id
    ORDER BY (lp.status = 'published') DESC, lp.revision DESC, lpi.sequence_no ASC
    LIMIT 1
) lg ON TRUE
WHERE c.source_type = 'lesson_takeaway'
  AND c.source_id = lt.id
  AND l.enrollment_id = c.enrollment_id
  AND c.learning_plan_item_id IS NULL;

CREATE FUNCTION guard_review_card_integrity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_student_id UUID;
    v_goal_enrollment_id UUID;
    v_goal_plan_status TEXT;
BEGIN
    SELECT student_id INTO STRICT v_student_id
        FROM enrollments
        WHERE id = NEW.enrollment_id
        FOR SHARE;

    IF NEW.student_id IS DISTINCT FROM v_student_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Review card student_id must match enrollment student_id';
    END IF;

    IF NEW.source_type = 'learner_saved' AND NEW.source_id IS DISTINCT FROM NEW.id THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Learner-saved review card source_id must equal card id';
    END IF;

    IF NEW.learning_plan_item_id IS NOT NULL THEN
        SELECT lp.enrollment_id, lp.status
            INTO STRICT v_goal_enrollment_id, v_goal_plan_status
            FROM learning_plan_items lpi
            JOIN learning_plans lp ON lp.id = lpi.plan_id
            WHERE lpi.id = NEW.learning_plan_item_id
            FOR SHARE OF lp;

        IF v_goal_enrollment_id IS DISTINCT FROM NEW.enrollment_id THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Review card learning goal must belong to the same enrollment';
        END IF;

        IF NEW.source_type = 'learner_saved'
            AND (TG_OP = 'INSERT' OR NEW.learning_plan_item_id IS DISTINCT FROM OLD.learning_plan_item_id)
            AND v_goal_plan_status <> 'published' THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Linking a learner-saved card to a goal requires a current published plan';
        END IF;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.version <> 1 THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'New review card must start at version 1';
        END IF;
        RETURN NEW;
    END IF;

    IF (
        NEW.id,
        NEW.enrollment_id,
        NEW.student_id,
        NEW.source_type,
        NEW.source_id,
        NEW.created_at
    ) IS DISTINCT FROM (
        OLD.id,
        OLD.enrollment_id,
        OLD.student_id,
        OLD.source_type,
        OLD.source_id,
        OLD.created_at
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Review card identity is immutable';
    END IF;

    IF NEW.version <> OLD.version + 1 THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Review card version must increment sequentially';
    END IF;

    IF OLD.source_type <> 'learner_saved' AND (
        NEW.prompt_front IS DISTINCT FROM OLD.prompt_front
        OR NEW.answer_back IS DISTINCT FROM OLD.answer_back
        OR NEW.example_sentence IS DISTINCT FROM OLD.example_sentence
        OR NEW.skill IS DISTINCT FROM OLD.skill
        OR NEW.category IS DISTINCT FROM OLD.category
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Synced review card content is immutable';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_practice_review_cards_integrity_guard
    BEFORE INSERT OR UPDATE ON ai_practice_review_cards
    FOR EACH ROW EXECUTE FUNCTION guard_review_card_integrity();

-- ============================================================================
-- 3. Append-Only Immutable Review Recall Logs
-- ============================================================================

CREATE TABLE ai_practice_review_logs (
    id UUID PRIMARY KEY,
    card_id UUID NOT NULL REFERENCES ai_practice_review_cards(id),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    student_id UUID NOT NULL REFERENCES users(id),
    rating TEXT NOT NULL CHECK (rating IN ('again', 'hard', 'good', 'easy')),
    recall_mode TEXT NOT NULL DEFAULT 'flip' CHECK (recall_mode IN ('flip', 'cloze', 'typed')),
    previous_box INTEGER NOT NULL CHECK (previous_box BETWEEN 1 AND 5),
    next_box INTEGER NOT NULL CHECK (next_box BETWEEN 1 AND 5),
    interval_days INTEGER NOT NULL CHECK (interval_days >= 0),
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ai_practice_review_logs_enrollment_time_idx
    ON ai_practice_review_logs (enrollment_id, reviewed_at DESC, id DESC);
CREATE INDEX ai_practice_review_logs_student_time_idx
    ON ai_practice_review_logs (student_id, reviewed_at DESC);
CREATE INDEX ai_practice_review_logs_card_time_idx
    ON ai_practice_review_logs (card_id, reviewed_at DESC);

CREATE FUNCTION guard_review_log_integrity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_card_enrollment_id UUID;
    v_card_student_id UUID;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Review logs are append-only';
    END IF;

    SELECT c.enrollment_id, c.student_id
        INTO STRICT v_card_enrollment_id, v_card_student_id
        FROM ai_practice_review_cards c
        WHERE c.id = NEW.card_id
        FOR SHARE;

    IF NEW.enrollment_id IS DISTINCT FROM v_card_enrollment_id
        OR NEW.student_id IS DISTINCT FROM v_card_student_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Review log scope must match parent review card';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_practice_review_logs_integrity_guard
    BEFORE INSERT OR UPDATE OR DELETE ON ai_practice_review_logs
    FOR EACH ROW EXECUTE FUNCTION guard_review_log_integrity();

GRANT SELECT ON ai_practice_review_logs TO app_reader;
GRANT INSERT ON ai_practice_review_logs TO app_writer;

REVOKE ALL ON FUNCTION
    guard_review_card_integrity(),
    guard_review_log_integrity()
    FROM PUBLIC;
