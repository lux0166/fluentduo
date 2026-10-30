CREATE FUNCTION guard_learning_error_update() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status<>'active' OR NEW.status<>'archived' OR NEW.version<>OLD.version+1
   OR (to_jsonb(NEW)-'status'-'version') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'version') THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Learning errors preserve immutable source context';
 END IF; RETURN NEW;
END; $$;
CREATE TRIGGER learning_error_update_guard BEFORE UPDATE ON learning_errors FOR EACH ROW EXECUTE FUNCTION guard_learning_error_update();
CREATE FUNCTION guard_practice_review() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.last_attempt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM practice_attempts WHERE id=NEW.last_attempt_id AND item_id=NEW.item_id) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Review attempt belongs to another item';
 END IF;
 IF TG_OP='UPDATE' AND (NEW.item_id<>OLD.item_id OR NEW.version<>OLD.version+1) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Review identity/version conflict';
 END IF; RETURN NEW;
END; $$;
CREATE TRIGGER practice_review_guard BEFORE INSERT OR UPDATE ON practice_reviews FOR EACH ROW EXECUTE FUNCTION guard_practice_review();
CREATE FUNCTION guard_criterion_observation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE enrollment UUID; plan_status TEXT;
BEGIN
 SELECT p.enrollment_id,p.status INTO STRICT enrollment,plan_status FROM learning_criteria c JOIN learning_plans p ON p.id=c.plan_id WHERE c.id=NEW.criterion_id;
 IF plan_status<>'published' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Observation requires published criteria'; END IF;
 IF NEW.submission_id IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM submissions s JOIN assignments a ON a.id=s.assignment_id WHERE s.id=NEW.submission_id AND a.enrollment_id=enrollment AND s.version=NEW.source_version AND s.reviewed_at IS NOT NULL) THEN
     RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Invalid reviewed submission context';
   END IF;
 ELSE
   IF NOT EXISTS(SELECT 1 FROM assessments a WHERE a.id=NEW.assessment_id AND a.enrollment_id=enrollment AND a.version=NEW.source_version AND a.status='published' AND a.rubric_version='internal-v1') THEN
     RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Invalid published assessment context';
   END IF;
 END IF;
 IF NEW.supersedes_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM criterion_observations WHERE id=NEW.supersedes_id AND criterion_id=NEW.criterion_id) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Observation correction criterion mismatch';
 END IF; RETURN NEW;
END; $$;
CREATE TRIGGER criterion_observation_guard BEFORE INSERT ON criterion_observations FOR EACH ROW EXECUTE FUNCTION guard_criterion_observation();
CREATE FUNCTION guard_assignment_criterion() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 IF (SELECT enrollment_id FROM assignments WHERE id=NEW.assignment_id)<>(SELECT p.enrollment_id FROM learning_criteria c JOIN learning_plans p ON p.id=c.plan_id WHERE c.id=NEW.criterion_id) THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Assignment criterion enrollment mismatch';
 END IF; RETURN NEW;
END; $$;
CREATE TRIGGER assignment_criterion_guard BEFORE INSERT ON assignment_criteria FOR EACH ROW EXECUTE FUNCTION guard_assignment_criterion();
REVOKE ALL ON FUNCTION guard_learning_error_update(),guard_practice_review(),guard_criterion_observation(),guard_assignment_criterion() FROM PUBLIC;
