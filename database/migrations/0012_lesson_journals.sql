-- Preparation and agenda are shared, append-only decision revisions.
CREATE TABLE lesson_preparations (
 id UUID PRIMARY KEY,
 lesson_id UUID NOT NULL REFERENCES lessons(id),
 version INTEGER NOT NULL CHECK(version>0),
 needs_help_with TEXT NOT NULL CHECK(length(btrim(needs_help_with)) BETWEEN 1 AND 3000),
 desired_outcome TEXT NOT NULL CHECK(length(btrim(desired_outcome)) BETWEEN 1 AND 2000),
 created_at TIMESTAMPTZ NOT NULL,
 UNIQUE(lesson_id,version)
);
CREATE TABLE lesson_agendas (
 id UUID PRIMARY KEY,
 lesson_id UUID NOT NULL REFERENCES lessons(id),
 version INTEGER NOT NULL CHECK(version>0),
 preparation_version INTEGER,
 focus TEXT NOT NULL CHECK(length(btrim(focus)) BETWEEN 1 AND 4000),
 criterion_id UUID REFERENCES learning_criteria(id),
 criterion_version INTEGER CHECK(criterion_version>0),
 criterion_label TEXT CHECK(length(btrim(criterion_label)) BETWEEN 1 AND 2000),
 error_id UUID REFERENCES learning_errors(id),
 error_version INTEGER CHECK(error_version>0),
 error_label TEXT CHECK(length(btrim(error_label)) BETWEEN 1 AND 2000),
 assignment_id UUID REFERENCES assignments(id),
 assignment_version INTEGER CHECK(assignment_version>0),
 assignment_label TEXT CHECK(length(btrim(assignment_label)) BETWEEN 1 AND 2000),
 created_at TIMESTAMPTZ NOT NULL,
 UNIQUE(lesson_id,version),
 FOREIGN KEY(lesson_id,preparation_version) REFERENCES lesson_preparations(lesson_id,version),
 CHECK(num_nonnulls(criterion_id,criterion_version,criterion_label) IN (0,3)),
 CHECK(num_nonnulls(error_id,error_version,error_label) IN (0,3)),
 CHECK(num_nonnulls(assignment_id,assignment_version,assignment_label) IN (0,3))
);
CREATE TABLE lesson_follow_up_actions (
 id UUID PRIMARY KEY,
 lesson_id UUID NOT NULL REFERENCES lessons(id),
 sequence_no SMALLINT NOT NULL CHECK(sequence_no BETWEEN 1 AND 10),
 owner_role TEXT NOT NULL CHECK(owner_role IN ('student','teacher')),
 task TEXT NOT NULL CHECK(length(btrim(task)) BETWEEN 1 AND 2000),
 due_at TIMESTAMPTZ NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','completed','cancelled')),
 result_text TEXT CHECK(length(btrim(result_text)) BETWEEN 1 AND 2000),
 cancellation_reason TEXT CHECK(length(btrim(cancellation_reason)) BETWEEN 1 AND 1000),
 closed_at TIMESTAMPTZ,
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TIMESTAMPTZ NOT NULL,
 UNIQUE(lesson_id,sequence_no),
 CHECK(due_at>created_at),
 CHECK((status='open' AND result_text IS NULL AND cancellation_reason IS NULL AND closed_at IS NULL)
    OR (status='completed' AND result_text IS NOT NULL AND cancellation_reason IS NULL AND closed_at IS NOT NULL)
    OR (status='cancelled' AND result_text IS NULL AND cancellation_reason IS NOT NULL AND closed_at IS NOT NULL)),
 CHECK(closed_at IS NULL OR closed_at>=created_at)
);
CREATE INDEX lesson_preparation_history ON lesson_preparations(lesson_id,created_at,id);
CREATE INDEX lesson_agenda_history ON lesson_agendas(lesson_id,created_at,id);

CREATE FUNCTION guard_lesson_journal_revision() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE latest INTEGER; state TEXT; starts TIMESTAMPTZ; enrollment UUID;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Journal revisions are immutable' USING ERRCODE='23514'; END IF;
 PERFORM id FROM lessons WHERE id=NEW.lesson_id FOR UPDATE;
 SELECT status,starts_at,enrollment_id INTO STRICT state,starts,enrollment FROM lesson_details WHERE id=NEW.lesson_id;
 IF state<>'scheduled' OR starts<=clock_timestamp() THEN
  RAISE EXCEPTION 'Lesson preparation window is closed' USING ERRCODE='23514';
 END IF;
 IF TG_TABLE_NAME='lesson_preparations' THEN
  SELECT COALESCE(max(version),0) INTO latest FROM lesson_preparations WHERE lesson_id=NEW.lesson_id;
 ELSE
  SELECT COALESCE(max(version),0) INTO latest FROM lesson_agendas WHERE lesson_id=NEW.lesson_id;
  IF NEW.preparation_version IS DISTINCT FROM (SELECT max(version) FROM lesson_preparations WHERE lesson_id=NEW.lesson_id) THEN
   RAISE EXCEPTION 'Agenda requires current preparation' USING ERRCODE='23514';
  END IF;
  IF NEW.criterion_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM learning_criteria c JOIN learning_plans p ON p.id=c.plan_id
    WHERE c.id=NEW.criterion_id AND p.enrollment_id=enrollment AND p.status='published' AND p.version=NEW.criterion_version AND c.label=NEW.criterion_label) THEN
   RAISE EXCEPTION 'Agenda criterion context mismatch' USING ERRCODE='23514';
  END IF;
  IF NEW.error_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM learning_error_details e WHERE e.id=NEW.error_id AND e.enrollment_id=enrollment AND e.status='active' AND e.version=NEW.error_version AND e.excerpt=NEW.error_label
    AND ((e.submission_id IS NOT NULL AND EXISTS(SELECT 1 FROM submissions s WHERE s.id=e.submission_id AND s.version=e.source_version AND s.reviewed_at IS NOT NULL))
      OR (e.lesson_id IS NOT NULL AND EXISTS(SELECT 1 FROM lesson_notes n WHERE n.lesson_id=e.lesson_id AND n.version=e.source_version)))) THEN
   RAISE EXCEPTION 'Agenda error context mismatch' USING ERRCODE='23514';
  END IF;
  IF NEW.assignment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM assignments a WHERE a.id=NEW.assignment_id AND a.enrollment_id=enrollment AND a.version=NEW.assignment_version AND a.title=NEW.assignment_label) THEN
   RAISE EXCEPTION 'Agenda assignment context mismatch' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.version<>latest+1 THEN RAISE EXCEPTION 'Journal version conflict' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lesson_preparation_guard BEFORE INSERT OR UPDATE OR DELETE ON lesson_preparations FOR EACH ROW EXECUTE FUNCTION guard_lesson_journal_revision();
CREATE TRIGGER lesson_agenda_guard BEFORE INSERT OR UPDATE OR DELETE ON lesson_agendas FOR EACH ROW EXECUTE FUNCTION guard_lesson_journal_revision();

CREATE FUNCTION guard_lesson_follow_up() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Follow-up history cannot be deleted' USING ERRCODE='23514'; END IF;
 PERFORM id FROM lessons WHERE id=NEW.lesson_id FOR UPDATE;
 IF TG_OP='INSERT' THEN
  IF (SELECT status FROM lessons WHERE id=NEW.lesson_id)<>'completed' OR NEW.status<>'open' OR NEW.version<>1 THEN
   RAISE EXCEPTION 'Follow-up requires completed lesson' USING ERRCODE='23514';
  END IF;
 ELSE
  IF OLD.status<>'open' OR NEW.status NOT IN ('completed','cancelled') OR NEW.version<>OLD.version+1
    OR (NEW.id,NEW.lesson_id,NEW.sequence_no,NEW.owner_role,NEW.task,NEW.due_at,NEW.created_at)
       IS DISTINCT FROM (OLD.id,OLD.lesson_id,OLD.sequence_no,OLD.owner_role,OLD.task,OLD.due_at,OLD.created_at) THEN
   RAISE EXCEPTION 'Follow-up transition is immutable' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lesson_follow_up_guard BEFORE INSERT OR UPDATE OR DELETE ON lesson_follow_up_actions FOR EACH ROW EXECUTE FUNCTION guard_lesson_follow_up();
GRANT SELECT ON lesson_preparations,lesson_agendas,lesson_follow_up_actions TO app_reader;
GRANT INSERT ON lesson_preparations,lesson_agendas,lesson_follow_up_actions TO app_writer;
GRANT UPDATE(status,result_text,cancellation_reason,closed_at,version) ON lesson_follow_up_actions TO app_writer;
REVOKE ALL ON FUNCTION guard_lesson_journal_revision(),guard_lesson_follow_up() FROM PUBLIC;
