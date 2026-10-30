CREATE TABLE learning_competencies (
  code TEXT PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  skill TEXT NOT NULL CHECK (skill IN ('listening','speaking','reading','writing')),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 250)
);
CREATE TABLE learning_criteria (
  id UUID PRIMARY KEY, plan_id UUID NOT NULL REFERENCES learning_plans(id),
  competency_code TEXT NOT NULL REFERENCES learning_competencies(code),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 1000),
  UNIQUE(plan_id,competency_code)
);
CREATE TABLE criterion_observations (
  id UUID PRIMARY KEY, criterion_id UUID NOT NULL REFERENCES learning_criteria(id),
  submission_id UUID REFERENCES submissions(id), assessment_id UUID REFERENCES assessments(id),
  source_version INTEGER NOT NULL CHECK(source_version>0),
  outcome TEXT NOT NULL CHECK(outcome IN ('needs_practice','with_support','independent')),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 2000),
  assessor_id UUID NOT NULL REFERENCES teacher_profiles(user_id), created_at TIMESTAMPTZ NOT NULL,
  supersedes_id UUID UNIQUE REFERENCES criterion_observations(id),
  CHECK(num_nonnulls(submission_id,assessment_id)=1),
  CHECK(supersedes_id IS NULL OR supersedes_id<>id)
);
CREATE INDEX criterion_observations_parent ON criterion_observations(criterion_id,created_at,id);
CREATE TABLE assignment_criteria (
  assignment_id UUID NOT NULL REFERENCES assignments(id), criterion_id UUID NOT NULL REFERENCES learning_criteria(id),
  PRIMARY KEY(assignment_id,criterion_id)
);
CREATE TABLE learning_content (
  id UUID PRIMARY KEY, author_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
  competency_code TEXT NOT NULL REFERENCES learning_competencies(code),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 250),
  prompt TEXT NOT NULL CHECK(length(prompt) BETWEEN 1 AND 10000),
  options JSONB NOT NULL CHECK(jsonb_typeof(options)='array' AND jsonb_array_length(options) BETWEEN 2 AND 6),
  correct_index INTEGER NOT NULL CHECK(correct_index>=0 AND correct_index<jsonb_array_length(options)),
  explanation TEXT NOT NULL CHECK(length(explanation) BETWEEN 1 AND 2000),
  support_level TEXT NOT NULL CHECK(support_level IN ('guided','independent','diagnostic')),
  estimated_minutes INTEGER NOT NULL CHECK(estimated_minutes BETWEEN 1 AND 60),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','retired')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE learning_errors (
  id UUID PRIMARY KEY, submission_id UUID REFERENCES submissions(id), lesson_id UUID REFERENCES lessons(id),
  source_version INTEGER NOT NULL CHECK(source_version>0),
  competency_code TEXT NOT NULL REFERENCES learning_competencies(code),
  excerpt TEXT NOT NULL CHECK(length(excerpt) BETWEEN 1 AND 2000),
  correction TEXT NOT NULL CHECK(length(correction) BETWEEN 1 AND 2000),
  author_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), created_at TIMESTAMPTZ NOT NULL,
  CHECK(num_nonnulls(submission_id,lesson_id)=1)
);
CREATE VIEW learning_error_details WITH (security_invoker=true) AS
 SELECT e.id,e.submission_id,e.lesson_id,e.source_version,e.competency_code,e.excerpt,e.correction,e.author_id,e.status,e.version,e.created_at,
   COALESCE(a.enrollment_id,l.enrollment_id) AS enrollment_id
 FROM learning_errors e LEFT JOIN submissions s ON s.id=e.submission_id
 LEFT JOIN assignments a ON a.id=s.assignment_id LEFT JOIN lessons l ON l.id=e.lesson_id;
CREATE TABLE practice_items (
  id UUID PRIMARY KEY, error_id UUID NOT NULL REFERENCES learning_errors(id),
  content_id UUID NOT NULL REFERENCES learning_content(id),
  assigned_by UUID NOT NULL REFERENCES teacher_profiles(user_id), created_at TIMESTAMPTZ NOT NULL,
  UNIQUE(error_id,content_id)
);
CREATE TABLE practice_attempts (
  id UUID PRIMARY KEY, item_id UUID NOT NULL REFERENCES practice_items(id),
  answer_index INTEGER NOT NULL CHECK(answer_index BETWEEN 0 AND 5), correct BOOLEAN NOT NULL,
  policy_version TEXT NOT NULL CHECK(policy_version='review-v1'), created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE practice_reviews (
  item_id UUID PRIMARY KEY REFERENCES practice_items(id), stage INTEGER NOT NULL CHECK(stage BETWEEN 0 AND 3),
  next_due_at TIMESTAMPTZ NOT NULL, last_attempt_id UUID UNIQUE REFERENCES practice_attempts(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0)
);
CREATE TABLE learning_recommendations (
  id UUID PRIMARY KEY, base_plan_id UUID NOT NULL REFERENCES learning_plans(id),
  kind TEXT NOT NULL CHECK(kind IN ('task','plan')), criterion_id UUID REFERENCES learning_criteria(id),
  content_id UUID REFERENCES learning_content(id),
  fingerprint TEXT NOT NULL, reason_code TEXT NOT NULL, policy_version TEXT NOT NULL CHECK(policy_version='learning-v1'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  decision_reason TEXT, decided_by UUID REFERENCES teacher_profiles(user_id), decided_at TIMESTAMPTZ,
  assignment_id UUID UNIQUE REFERENCES assignments(id), draft_plan_id UUID UNIQUE REFERENCES learning_plans(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), created_at TIMESTAMPTZ NOT NULL,
  CHECK((kind='task' AND criterion_id IS NOT NULL AND content_id IS NOT NULL AND draft_plan_id IS NULL) OR (kind='plan' AND criterion_id IS NULL AND content_id IS NULL AND assignment_id IS NULL)),
  CHECK((status='pending' AND decided_by IS NULL AND decided_at IS NULL) OR(status<>'pending' AND decided_by IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE TABLE criterion_decisions (
  id UUID PRIMARY KEY, criterion_id UUID NOT NULL REFERENCES learning_criteria(id),
  fingerprint TEXT NOT NULL, reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 2000),
  mentor_id UUID NOT NULL REFERENCES teacher_profiles(user_id), created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE criterion_decision_evidence (
  decision_id UUID NOT NULL REFERENCES criterion_decisions(id), observation_id UUID NOT NULL REFERENCES criterion_observations(id),
  PRIMARY KEY(decision_id,observation_id)
);
CREATE FUNCTION guard_learning_content() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status<>'draft' AND (NEW.status<>'retired' OR
    (to_jsonb(NEW)-'status'-'version') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'version')) THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Published learning content is immutable';
  END IF;
  IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Content version conflict'; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER learning_content_guard BEFORE UPDATE ON learning_content FOR EACH ROW EXECUTE FUNCTION guard_learning_content();
CREATE FUNCTION guard_learning_criteria() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE p UUID;
BEGIN
 p=CASE WHEN TG_OP='DELETE' THEN OLD.plan_id ELSE NEW.plan_id END;
 IF (SELECT status FROM learning_plans WHERE id=p FOR SHARE)<>'draft' THEN
   RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Published criteria are immutable';
 END IF;
 IF TG_OP='UPDATE' AND NEW.plan_id<>OLD.plan_id THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Criterion parent immutable'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER learning_criteria_guard BEFORE INSERT OR UPDATE OR DELETE ON learning_criteria FOR EACH ROW EXECUTE FUNCTION guard_learning_criteria();
GRANT SELECT ON learning_competencies,learning_criteria,criterion_observations,assignment_criteria,learning_content,learning_errors,learning_error_details,practice_items,practice_attempts,practice_reviews,learning_recommendations,criterion_decisions,criterion_decision_evidence TO app_reader;
GRANT INSERT ON learning_competencies,learning_criteria,criterion_observations,assignment_criteria,learning_content,learning_errors,practice_items,practice_attempts,practice_reviews,learning_recommendations,criterion_decisions,criterion_decision_evidence TO app_writer;
GRANT UPDATE ON learning_content,learning_errors,practice_reviews,learning_recommendations TO app_writer;
GRANT UPDATE,DELETE ON learning_criteria TO app_writer;
REVOKE ALL ON FUNCTION guard_learning_content(),guard_learning_criteria() FROM PUBLIC;
