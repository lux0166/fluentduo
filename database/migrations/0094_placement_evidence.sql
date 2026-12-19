-- The existing assessment row is a per-student projection, not a submission ID.
CREATE TABLE placement_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES student_profiles(user_id),
    source TEXT NOT NULL CHECK (source IN ('ai', 'bank', 'direct')),
    form_version TEXT,
    snapshot_hash TEXT,
    state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'submitted', 'closed')),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    submitted_at TIMESTAMPTZ,
    UNIQUE (student_id, id),
    CHECK (source = 'direct' OR
        (NULLIF(btrim(form_version), '') IS NOT NULL AND NULLIF(btrim(snapshot_hash), '') IS NOT NULL)),
    CHECK ((state <> 'submitted' OR (submitted_at IS NOT NULL AND source <> 'direct'))
        AND (state <> 'open' OR submitted_at IS NULL))
);

CREATE UNIQUE INDEX placement_attempts_one_open ON placement_attempts(student_id) WHERE state = 'open';

ALTER TABLE first_conversation_assessments
    ADD COLUMN active_attempt_id UUID,
    ADD CONSTRAINT placement_active_attempt_owner FOREIGN KEY (student_id, active_attempt_id)
        REFERENCES placement_attempts(student_id, id);

CREATE TABLE placement_submissions (
    attempt_id UUID PRIMARY KEY REFERENCES placement_attempts(id),
    input_revision INTEGER NOT NULL CHECK (input_revision >= 0),
    form_snapshot JSONB NOT NULL CHECK (jsonb_typeof(form_snapshot) = 'object'),
    responses JSONB NOT NULL CHECK (jsonb_typeof(responses) = 'object'),
    writing_drafts JSONB NOT NULL CHECK (jsonb_typeof(writing_drafts) = 'object'),
    objective_result JSONB NOT NULL CHECK (jsonb_typeof(objective_result) = 'object'),
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- A/B tasks encode the evaluation phase and condition in kind.
CREATE TABLE placement_jobs (
    attempt_id UUID NOT NULL REFERENCES placement_attempts(id),
    kind TEXT NOT NULL CHECK (length(btrim(kind)) BETWEEN 1 AND 100),
    input_revision INTEGER NOT NULL CHECK (input_revision >= 0),
    rater_slot TEXT NOT NULL CHECK (rater_slot IN ('A', 'B', 'system')),
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','running','retryable','done','failed')),
    tries INTEGER NOT NULL DEFAULT 0 CHECK (tries >= 0),
    run_after TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lease_until TIMESTAMPTZ,
    lease_token UUID,
    last_error_code TEXT CHECK (last_error_code ~ '^[A-Z0-9_]{1,64}$'),
    PRIMARY KEY (attempt_id, kind, input_revision, rater_slot),
    CHECK ((state = 'running') = (lease_token IS NOT NULL)),
    CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);
CREATE INDEX placement_jobs_due ON placement_jobs(state, run_after)
    WHERE state IN ('pending','retryable');
CREATE INDEX placement_jobs_expiring ON placement_jobs(lease_until) WHERE state = 'running';

CREATE TABLE placement_ratings (
    attempt_id UUID NOT NULL REFERENCES placement_attempts(id),
    input_revision INTEGER NOT NULL CHECK (input_revision >= 0),
    phase TEXT NOT NULL CHECK (phase IN ('before', 'after')),
    condition_id TEXT NOT NULL CHECK (btrim(condition_id) <> ''),
    rater_slot TEXT NOT NULL CHECK (rater_slot IN ('A', 'B')),
    model_version TEXT NOT NULL CHECK (btrim(model_version) <> ''),
    rubric_version TEXT NOT NULL CHECK (btrim(rubric_version) <> ''),
    evidence_hash TEXT NOT NULL CHECK (btrim(evidence_hash) <> ''),
    prediction TEXT NOT NULL CHECK (prediction IN ('pass','fail','insufficient')),
    priority TEXT CHECK (priority IN ('reading','speaking','writing','listening')),
    reason_vi TEXT NOT NULL,
    latency_ms INTEGER CHECK (latency_ms >= 0),
    cost NUMERIC(14,8) CHECK (cost >= 0),
    status TEXT NOT NULL CHECK (status IN ('scored','insufficient')),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (attempt_id, input_revision, phase, condition_id, rater_slot),
    CHECK ((prediction = 'insufficient') = (status = 'insufficient'))
);

CREATE TABLE placement_observations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id UUID NOT NULL REFERENCES placement_attempts(id),
    lesson_id UUID NOT NULL REFERENCES lessons(id),
    teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    skill TEXT NOT NULL CHECK (skill IN ('reading','speaking','writing','listening')),
    task_version TEXT NOT NULL CHECK (btrim(task_version) <> ''),
    phase TEXT NOT NULL CHECK (phase IN ('independent','assisted','transfer')),
    result JSONB NOT NULL CHECK (jsonb_typeof(result) = 'object'),
    support JSONB NOT NULL CHECK (jsonb_typeof(support) = 'array'),
    revision INTEGER NOT NULL CHECK (revision > 0),
    replaces_id UUID,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (attempt_id, revision),
    UNIQUE (attempt_id, id),
    FOREIGN KEY (attempt_id, replaces_id) REFERENCES placement_observations(attempt_id, id),
    CHECK (id IS DISTINCT FROM replaces_id)
);
CREATE INDEX placement_observations_lesson ON placement_observations(lesson_id, skill);

-- Check assignment at capture time. Future teacher changes must not rewrite authorship.
CREATE FUNCTION check_placement_observation_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM placement_attempts p
        JOIN lesson_details l ON l.student_id = p.student_id
        WHERE p.id = NEW.attempt_id AND l.id = NEW.lesson_id AND l.teacher_id = NEW.teacher_id
          AND l.status IN ('scheduled', 'completed')
    ) THEN
        RAISE EXCEPTION 'Placement observation does not match lesson' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER placement_observation_owner BEFORE INSERT ON placement_observations
    FOR EACH ROW EXECUTE FUNCTION check_placement_observation_owner();

CREATE TABLE placement_decisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id UUID NOT NULL REFERENCES placement_attempts(id),
    evidence_version INTEGER NOT NULL CHECK (evidence_version >= 0),
    status TEXT NOT NULL CHECK (status IN ('provisional','review_required','confirmed')),
    skill_profile JSONB NOT NULL CHECK (jsonb_typeof(skill_profile) = 'object'),
    recommendation JSONB NOT NULL CHECK (jsonb_typeof(recommendation) = 'object'),
    reviewer_id UUID REFERENCES teacher_profiles(user_id),
    reviewed_at TIMESTAMPTZ,
    UNIQUE (attempt_id, evidence_version),
    CHECK ((reviewer_id IS NULL) = (reviewed_at IS NULL)),
    CHECK (status <> 'confirmed' OR reviewer_id IS NOT NULL)
);

-- A proposal can be reviewed in place, but late writes must not replace a final decision.
CREATE FUNCTION check_placement_decision_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.status = 'confirmed' THEN
        RAISE EXCEPTION 'Placement decision already confirmed' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM placement_attempts
        WHERE id = NEW.attempt_id AND revision = NEW.evidence_version
        FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Stale placement evidence' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER placement_decision_version BEFORE INSERT OR UPDATE ON placement_decisions
    FOR EACH ROW EXECUTE FUNCTION check_placement_decision_version();

-- Runtime may append evidence but cannot alter past answers, observations or model verdicts.
GRANT SELECT ON placement_attempts, placement_jobs, placement_observations,
    placement_ratings, placement_decisions TO app_reader;
GRANT SELECT, INSERT ON placement_attempts, placement_submissions, placement_jobs,
    placement_observations, placement_ratings, placement_decisions TO app_writer;
GRANT UPDATE (state, revision, submitted_at) ON placement_attempts TO app_writer;
GRANT UPDATE (state, tries, run_after, lease_until, lease_token, last_error_code)
    ON placement_jobs TO app_writer;
GRANT UPDATE (status, skill_profile, recommendation, reviewer_id, reviewed_at)
    ON placement_decisions TO app_writer;
