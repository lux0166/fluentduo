-- Extend ai_practice_review_cards and guard_review_card_integrity() for teacher-pushed lesson vocab cards.

ALTER TABLE ai_practice_review_cards
    DROP CONSTRAINT ai_practice_review_cards_source_type_check,
    ADD CONSTRAINT ai_practice_review_cards_source_type_check
        CHECK (source_type IN ('lesson_error', 'lesson_takeaway', 'ai_practice_error', 'learner_saved', 'teacher_pushed')),
    ADD COLUMN source_lesson_id UUID REFERENCES lessons(id),
    ADD COLUMN created_by UUID REFERENCES users(id);

CREATE UNIQUE INDEX ai_practice_review_cards_teacher_front_uidx
    ON ai_practice_review_cards (
        enrollment_id,
        LOWER(REGEXP_REPLACE(BTRIM(prompt_front), '\s+', ' ', 'g'))
    )
    WHERE source_type = 'teacher_pushed';

CREATE INDEX ai_practice_review_cards_source_lesson_idx
    ON ai_practice_review_cards (source_lesson_id, created_at DESC)
    WHERE source_lesson_id IS NOT NULL;

CREATE OR REPLACE FUNCTION guard_review_card_integrity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_student_id UUID;
    v_goal_enrollment_id UUID;
    v_goal_plan_status TEXT;
    v_lesson_enrollment_id UUID;
BEGIN
    SELECT student_id INTO STRICT v_student_id
        FROM enrollments
        WHERE id = NEW.enrollment_id
        FOR SHARE;

    IF NEW.student_id IS DISTINCT FROM v_student_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Review card student_id must match enrollment student_id';
    END IF;

    IF NEW.source_type IN ('learner_saved', 'teacher_pushed') AND NEW.source_id IS DISTINCT FROM NEW.id THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Direct review card source_id must equal card id';
    END IF;

    IF NEW.source_type = 'teacher_pushed' THEN
        IF NEW.created_by IS NULL THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Teacher-pushed review card requires created_by';
        END IF;
        IF NEW.source_lesson_id IS NOT NULL THEN
            SELECT enrollment_id
                INTO STRICT v_lesson_enrollment_id
                FROM lessons
                WHERE id = NEW.source_lesson_id
                FOR SHARE;
            IF v_lesson_enrollment_id IS DISTINCT FROM NEW.enrollment_id THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Review card source_lesson_id must belong to the same enrollment';
            END IF;
        END IF;
    ELSIF NEW.source_lesson_id IS NOT NULL OR NEW.created_by IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Only teacher-pushed review cards may set source_lesson_id or created_by';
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

        IF NEW.source_type IN ('learner_saved', 'teacher_pushed')
            AND (TG_OP = 'INSERT' OR NEW.learning_plan_item_id IS DISTINCT FROM OLD.learning_plan_item_id)
            AND v_goal_plan_status <> 'published' THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Linking a direct review card to a goal requires a current published plan';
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
        NEW.source_lesson_id,
        NEW.created_by,
        NEW.created_at
    ) IS DISTINCT FROM (
        OLD.id,
        OLD.enrollment_id,
        OLD.student_id,
        OLD.source_type,
        OLD.source_id,
        OLD.source_lesson_id,
        OLD.created_by,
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

REVOKE ALL ON FUNCTION guard_review_card_integrity() FROM PUBLIC;
