-- Criterion/enrollment are derived from the immutable baseline observation.
CREATE TABLE learning_improvement_cycles (
 id UUID PRIMARY KEY,
 baseline_observation_id UUID NOT NULL REFERENCES criterion_observations(id),
 reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000),
 created_by UUID NOT NULL REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL,
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0)
);
CREATE INDEX learning_improvement_baseline ON learning_improvement_cycles(baseline_observation_id);
CREATE TABLE learning_improvement_tasks (
 cycle_id UUID NOT NULL REFERENCES learning_improvement_cycles(id),
 phase TEXT NOT NULL CHECK(phase IN ('practice','reassessment')),
 assignment_id UUID NOT NULL UNIQUE REFERENCES assignments(id),
 content_id UUID NOT NULL REFERENCES learning_content(id),
 practice_version INTEGER CHECK(practice_version>0),
 CHECK((phase='practice')=(practice_version IS NULL)),
 PRIMARY KEY(cycle_id,phase)
);
CREATE TABLE learning_improvement_closures (
 cycle_id UUID PRIMARY KEY REFERENCES learning_improvement_cycles(id),
 after_observation_id UUID REFERENCES criterion_observations(id),
 result TEXT NOT NULL CHECK(result IN ('improved','not_improved','cancelled')),
 reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000),
 mentor_id UUID NOT NULL REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL,
 CHECK((result='cancelled')=(after_observation_id IS NULL))
);
CREATE FUNCTION guard_improvement_cycle() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Improvement cycle is historical' USING ERRCODE='23514'; END IF;
 IF (NEW.id,NEW.baseline_observation_id,NEW.reason,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM (OLD.id,OLD.baseline_observation_id,OLD.reason,OLD.created_by,OLD.created_at)
   OR NEW.version<>OLD.version+1 THEN
  RAISE EXCEPTION 'Only the cycle version may advance' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER improvement_cycle_guard BEFORE UPDATE OR DELETE ON learning_improvement_cycles FOR EACH ROW EXECUTE FUNCTION guard_improvement_cycle();
CREATE FUNCTION guard_improvement_link() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE base_criterion UUID; base_enrollment UUID; base_code TEXT;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Improvement evidence is immutable' USING ERRCODE='23514'; END IF;
 SELECT o.criterion_id,p.enrollment_id,c.competency_code INTO base_criterion,base_enrollment,base_code
 FROM learning_improvement_cycles x JOIN criterion_observations o ON o.id=x.baseline_observation_id
 JOIN learning_criteria c ON c.id=o.criterion_id JOIN learning_plans p ON p.id=c.plan_id WHERE x.id=NEW.cycle_id;
 IF TG_TABLE_NAME='learning_improvement_tasks' THEN
  IF NOT EXISTS(SELECT 1 FROM assignments a JOIN assignment_criteria ac ON ac.assignment_id=a.id
     JOIN learning_content content ON content.id=NEW.content_id
     WHERE a.id=NEW.assignment_id AND a.enrollment_id=base_enrollment AND ac.criterion_id=base_criterion
       AND content.competency_code=base_code AND content.status='published'
       AND content.support_level=CASE WHEN NEW.phase='practice' THEN 'guided' ELSE 'independent' END) THEN
   RAISE EXCEPTION 'Improvement task context mismatch' USING ERRCODE='23514';
  END IF;
 ELSE
  IF NEW.result<>'cancelled' AND NOT EXISTS(
   SELECT 1 FROM criterion_observations o JOIN submissions s ON s.id=o.submission_id
   JOIN learning_improvement_tasks t ON t.assignment_id=s.assignment_id
   WHERE o.id=NEW.after_observation_id AND o.criterion_id=base_criterion
     AND t.cycle_id=NEW.cycle_id AND t.phase='reassessment' AND s.reviewed_at IS NOT NULL
     AND s.version=o.source_version) THEN
   RAISE EXCEPTION 'Improvement conclusion context mismatch' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER improvement_task_guard BEFORE INSERT OR UPDATE OR DELETE ON learning_improvement_tasks FOR EACH ROW EXECUTE FUNCTION guard_improvement_link();
CREATE TRIGGER improvement_closure_guard BEFORE INSERT OR UPDATE OR DELETE ON learning_improvement_closures FOR EACH ROW EXECUTE FUNCTION guard_improvement_link();
GRANT SELECT ON learning_improvement_cycles,learning_improvement_tasks,learning_improvement_closures TO app_reader;
GRANT INSERT ON learning_improvement_cycles,learning_improvement_tasks,learning_improvement_closures TO app_writer;
GRANT UPDATE(version) ON learning_improvement_cycles TO app_writer;
REVOKE ALL ON FUNCTION guard_improvement_cycle(),guard_improvement_link() FROM PUBLIC;
