-- Keep all observations in a lesson on one attempt, including concurrent first inserts.
-- btree_gist is installed by 0001_identity_operations.sql.
ALTER TABLE placement_observations
    ADD CONSTRAINT placement_lesson_attempt EXCLUDE USING gist
        (lesson_id WITH =, attempt_id WITH <>);

CREATE UNIQUE INDEX placement_one_correction
    ON placement_observations(replaces_id) WHERE replaces_id IS NOT NULL;

CREATE FUNCTION check_placement_observation_lineage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    active_id UUID;
BEGIN
    -- The legacy link may be null for a direct assessment or a pre-migration profile.
    SELECT a.active_attempt_id INTO active_id
      FROM first_conversation_assessments a
      JOIN placement_attempts p ON p.student_id = a.student_id
     WHERE p.id = NEW.attempt_id
     FOR SHARE OF a;
    IF active_id IS NOT NULL AND active_id <> NEW.attempt_id THEN
        RAISE EXCEPTION 'Superseded placement attempt'
            USING ERRCODE = '23514', CONSTRAINT = 'placement_current_attempt';
    END IF;

    IF NEW.replaces_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM placement_observations original
         WHERE original.id = NEW.replaces_id AND original.attempt_id = NEW.attempt_id
           AND original.lesson_id = NEW.lesson_id AND original.teacher_id = NEW.teacher_id
           AND original.skill = NEW.skill AND original.phase = NEW.phase
           AND original.task_version = NEW.task_version AND original.revision < NEW.revision
    ) THEN
        RAISE EXCEPTION 'Invalid placement observation correction'
            USING ERRCODE = '23514', CONSTRAINT = 'placement_correction_scope';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER placement_observation_lineage BEFORE INSERT ON placement_observations
    FOR EACH ROW EXECUTE FUNCTION check_placement_observation_lineage();
