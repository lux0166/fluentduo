-- Isolated Assessment RAG schema for controlled writing feedback experiments.
-- Purely additive: never alters existing placement grading tables or constraints.

CREATE TABLE assessment_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    source_key TEXT NOT NULL CHECK (length(btrim(source_key)) BETWEEN 1 AND 100),
    version INTEGER NOT NULL CHECK (version > 0),
    kind TEXT NOT NULL CHECK (kind IN ('rule', 'example')),
    rubric_version TEXT NOT NULL CHECK (length(btrim(rubric_version)) BETWEEN 1 AND 64),
    license_scope TEXT NOT NULL CHECK (length(btrim(license_scope)) BETWEEN 1 AND 64),
    allow_external BOOLEAN NOT NULL DEFAULT FALSE,
    checksum TEXT NOT NULL CHECK (checksum ~ '^[a-f0-9]{64}$'),
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'approved', 'active', 'revoked', 'expired')),
    priority INTEGER NOT NULL DEFAULT 0,
    conflict_group TEXT CHECK (conflict_group IS NULL OR length(btrim(conflict_group)) BETWEEN 1 AND 64),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    revoke_reason TEXT CHECK (revoke_reason IS NULL OR length(btrim(revoke_reason)) BETWEEN 1 AND 128),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (scope_id, id),
    UNIQUE (scope_id, source_key, version),
    CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
    CHECK (status NOT IN ('approved', 'active') OR approved_at IS NOT NULL)
);

CREATE INDEX assessment_sources_scope_rubric_status_idx
    ON assessment_sources(scope_id, rubric_version, kind, status);

CREATE FUNCTION guard_assessment_source_immutability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.scope_id IS DISTINCT FROM OLD.scope_id
        OR NEW.source_key IS DISTINCT FROM OLD.source_key
        OR NEW.version IS DISTINCT FROM OLD.version
        OR NEW.kind IS DISTINCT FROM OLD.kind
        OR NEW.rubric_version IS DISTINCT FROM OLD.rubric_version
        OR NEW.checksum IS DISTINCT FROM OLD.checksum THEN
        RAISE EXCEPTION 'Immutable assessment source version cannot change content or identity'
            USING ERRCODE = '23514';
    END IF;
    IF OLD.status = 'revoked' AND NEW.status <> 'revoked' THEN
        RAISE EXCEPTION 'Revoked assessment source cannot be restored'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER assessment_source_immutability
    BEFORE UPDATE ON assessment_sources
    FOR EACH ROW EXECUTE FUNCTION guard_assessment_source_immutability();

CREATE TABLE assessment_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    source_id UUID NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal > 0),
    task_type TEXT NOT NULL CHECK (task_type IN ('email_confirmation', 'workplace_proposal')),
    criterion TEXT NOT NULL
        CHECK (criterion IN ('task_achievement', 'coherence', 'lexical_resource', 'grammar_accuracy')),
    locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'vi')),
    requirement_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    band TEXT NOT NULL DEFAULT 'all' CHECK (length(btrim(band)) BETWEEN 1 AND 32),
    body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
    offsets JSONB NOT NULL CHECK (jsonb_typeof(offsets) = 'object'),
    prompt_injection_flagged BOOLEAN NOT NULL DEFAULT FALSE,
    search_vector TSVECTOR NOT NULL DEFAULT ''::tsvector,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (scope_id, id),
    UNIQUE (scope_id, source_id, ordinal),
    FOREIGN KEY (scope_id, source_id) REFERENCES assessment_sources(scope_id, id)
);

CREATE FUNCTION set_assessment_chunk_search_vector() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.search_vector := to_tsvector(
        'simple',
        coalesce(NEW.body, '') || ' ' || coalesce(array_to_string(NEW.requirement_tags, ' '), '')
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER assessment_chunk_search_vector_init
    BEFORE INSERT ON assessment_chunks
    FOR EACH ROW EXECUTE FUNCTION set_assessment_chunk_search_vector();

CREATE INDEX assessment_chunks_lookup_idx
    ON assessment_chunks(scope_id, task_type, criterion, locale);
CREATE INDEX assessment_chunks_search_gin_idx
    ON assessment_chunks USING GIN(search_vector);
CREATE INDEX assessment_chunks_tags_gin_idx
    ON assessment_chunks USING GIN(requirement_tags);

CREATE FUNCTION guard_assessment_chunk_immutability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Assessment chunks are immutable; publish a new source version instead'
        USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER assessment_chunk_immutability
    BEFORE UPDATE ON assessment_chunks
    FOR EACH ROW EXECUTE FUNCTION guard_assessment_chunk_immutability();

CREATE TABLE assessment_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    rubric_version TEXT NOT NULL CHECK (length(btrim(rubric_version)) BETWEEN 1 AND 64),
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'frozen', 'active', 'retired')),
    manifest_hash TEXT NOT NULL CHECK (manifest_hash ~ '^[a-f0-9]{64}$'),
    parent_id UUID,
    benchmark_passed BOOLEAN NOT NULL DEFAULT FALSE,
    benchmark_report_hash TEXT CHECK (benchmark_report_hash IS NULL OR benchmark_report_hash ~ '^[a-f0-9]{64}$'),
    activated_by UUID REFERENCES users(id),
    activated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (scope_id, id),
    FOREIGN KEY (scope_id, parent_id) REFERENCES assessment_snapshots(scope_id, id),
    CHECK (id IS DISTINCT FROM parent_id),
    CHECK (status <> 'active' OR (benchmark_passed AND benchmark_report_hash IS NOT NULL AND activated_at IS NOT NULL))
);

CREATE UNIQUE INDEX assessment_snapshots_one_active
    ON assessment_snapshots(scope_id, rubric_version)
    WHERE status = 'active';

CREATE TABLE assessment_snapshot_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    snapshot_id UUID NOT NULL,
    source_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (scope_id, snapshot_id, source_id),
    FOREIGN KEY (scope_id, snapshot_id) REFERENCES assessment_snapshots(scope_id, id),
    FOREIGN KEY (scope_id, source_id) REFERENCES assessment_sources(scope_id, id)
);

CREATE INDEX assessment_snapshot_items_source_idx
    ON assessment_snapshot_items(scope_id, source_id);

CREATE FUNCTION guard_frozen_snapshot_items() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    snap_status TEXT;
    target_scope TEXT;
    target_snapshot UUID;
BEGIN
    IF TG_OP = 'DELETE' THEN
        target_scope := OLD.scope_id;
        target_snapshot := OLD.snapshot_id;
    ELSE
        target_scope := NEW.scope_id;
        target_snapshot := NEW.snapshot_id;
    END IF;
    SELECT status INTO snap_status
    FROM assessment_snapshots
    WHERE scope_id = target_scope AND id = target_snapshot
    FOR SHARE;
    IF snap_status IS DISTINCT FROM 'draft' THEN
        RAISE EXCEPTION 'Frozen or active assessment snapshot cannot modify source membership'
            USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER assessment_snapshot_items_frozen_guard
    BEFORE INSERT OR DELETE ON assessment_snapshot_items
    FOR EACH ROW EXECUTE FUNCTION guard_frozen_snapshot_items();

CREATE TABLE assessment_rag_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    attempt_id UUID NOT NULL REFERENCES placement_attempts(id),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    input_revision INTEGER NOT NULL CHECK (input_revision >= 0),
    consent_version INTEGER NOT NULL CHECK (consent_version >= 0),
    comparison_key TEXT NOT NULL CHECK (length(btrim(comparison_key)) BETWEEN 1 AND 128),
    rubric_version TEXT NOT NULL CHECK (length(btrim(rubric_version)) BETWEEN 1 AND 64),
    snapshot_id UUID,
    prompt_version TEXT NOT NULL CHECK (length(btrim(prompt_version)) BETWEEN 1 AND 64),
    arm TEXT NOT NULL CHECK (arm IN ('M3', 'M4a', 'M4b')),
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'complete', 'partial', 'stale', 'cancelled', 'failed')),
    lease_token UUID,
    lease_until TIMESTAMPTZ,
    retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    request_key TEXT NOT NULL CHECK (request_key ~ '^[a-f0-9]{64}$'),
    latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
    total_tokens INTEGER CHECK (total_tokens IS NULL OR total_tokens >= 0),
    estimated_cost_usd NUMERIC(14, 8) CHECK (estimated_cost_usd IS NULL OR estimated_cost_usd >= 0),
    error_code TEXT CHECK (error_code IS NULL OR error_code ~ '^[A-Z0-9_]{1,64}$'),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (scope_id, id),
    UNIQUE (scope_id, request_key),
    FOREIGN KEY (scope_id, snapshot_id) REFERENCES assessment_snapshots(scope_id, id),
    CHECK ((status = 'running') = (lease_token IS NOT NULL)),
    CHECK ((lease_token IS NULL) = (lease_until IS NULL)),
    CHECK (arm = 'M3' OR snapshot_id IS NOT NULL)
);

CREATE INDEX assessment_rag_runs_queue_idx
    ON assessment_rag_runs(scope_id, status, created_at)
    WHERE status IN ('queued', 'running');
CREATE INDEX assessment_rag_runs_attempt_idx
    ON assessment_rag_runs(scope_id, attempt_id, enrollment_id, created_at DESC);

CREATE TABLE assessment_rag_ratings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    run_id UUID NOT NULL,
    slot TEXT NOT NULL CHECK (slot IN ('A', 'B')),
    actual_model TEXT NOT NULL CHECK (length(btrim(actual_model)) BETWEEN 1 AND 128),
    task_id TEXT NOT NULL CHECK (task_id IN ('task1', 'task2')),
    criterion TEXT NOT NULL
        CHECK (criterion IN ('task_achievement', 'coherence', 'lexical_resource', 'grammar_accuracy')),
    score INTEGER CHECK (score IS NULL OR score BETWEEN 0 AND 100),
    evidence_kind TEXT NOT NULL CHECK (evidence_kind IN ('cited', 'missing_requirement', 'abstain')),
    reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
    abstain_code TEXT CHECK (
        abstain_code IS NULL OR abstain_code IN (
            'insufficient_source',
            'conflicting_rules',
            'invalid_citation',
            'model_abstain',
            'schema_invalid',
            'model_mismatch',
            'budget_exceeded',
            'provider_error'
        )
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (scope_id, id),
    UNIQUE (run_id, slot, task_id, criterion),
    FOREIGN KEY (scope_id, run_id) REFERENCES assessment_rag_runs(scope_id, id),
    CHECK ((abstain_code IS NULL) = (score IS NOT NULL))
);

CREATE TABLE assessment_rag_citations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    rating_id UUID NOT NULL,
    chunk_id UUID NOT NULL,
    sentence_ids INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (scope_id, rating_id, chunk_id),
    FOREIGN KEY (scope_id, rating_id) REFERENCES assessment_rag_ratings(scope_id, id),
    FOREIGN KEY (scope_id, chunk_id) REFERENCES assessment_chunks(scope_id, id)
);

CREATE FUNCTION guard_rag_citation_snapshot_membership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    target_snapshot UUID;
    target_criterion TEXT;
BEGIN
    SELECT r.snapshot_id, rt.criterion
    INTO target_snapshot, target_criterion
    FROM assessment_rag_ratings rt
    JOIN assessment_rag_runs r ON r.scope_id = rt.scope_id AND r.id = rt.run_id
    WHERE rt.scope_id = NEW.scope_id AND rt.id = NEW.rating_id;

    IF target_snapshot IS NULL THEN
        RAISE EXCEPTION 'Citations require a snapshot-bound RAG run' USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM assessment_chunks ch
        JOIN assessment_sources src ON src.scope_id = ch.scope_id AND src.id = ch.source_id
        JOIN assessment_snapshot_items si
            ON si.scope_id = src.scope_id
           AND si.snapshot_id = target_snapshot
           AND si.source_id = src.id
        WHERE ch.scope_id = NEW.scope_id
          AND ch.id = NEW.chunk_id
          AND ch.criterion = target_criterion
          AND ch.prompt_injection_flagged = FALSE
          AND src.allow_external = TRUE
          AND src.status IN ('approved', 'active')
          AND src.revoked_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Cited chunk does not belong to run snapshot or is unauthorized'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assessment_rag_citation_membership
    BEFORE INSERT ON assessment_rag_citations
    FOR EACH ROW EXECUTE FUNCTION guard_rag_citation_snapshot_membership();

-- Restricted teacher feedback table: never exposed via retrieval view.
CREATE TABLE assessment_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    decision_id UUID NOT NULL REFERENCES placement_decisions(id),
    attempt_id UUID NOT NULL REFERENCES placement_attempts(id),
    student_id UUID NOT NULL REFERENCES student_profiles(user_id),
    evidence_version INTEGER NOT NULL CHECK (evidence_version >= 0),
    comparison_key TEXT NOT NULL CHECK (length(btrim(comparison_key)) BETWEEN 1 AND 128),
    task_id TEXT NOT NULL CHECK (task_id IN ('task1', 'task2')),
    criterion TEXT NOT NULL
        CHECK (criterion IN ('task_achievement', 'coherence', 'lexical_resource', 'grammar_accuracy')),
    teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    teacher_score INTEGER NOT NULL CHECK (teacher_score BETWEEN 0 AND 100),
    error_tag TEXT NOT NULL CHECK (length(btrim(error_tag)) BETWEEN 1 AND 64),
    rationale TEXT NOT NULL CHECK (length(btrim(rationale)) BETWEEN 1 AND 1000),
    revision INTEGER NOT NULL CHECK (revision > 0),
    supersedes_id UUID,
    reuse_permission_version INTEGER CHECK (reuse_permission_version IS NULL OR reuse_permission_version >= 0),
    label_kind TEXT NOT NULL DEFAULT 'post_ai_candidate'
        CHECK (label_kind IN ('post_ai_candidate', 'blind_research')),
    state TEXT NOT NULL DEFAULT 'recorded'
        CHECK (state IN ('recorded', 'blocked', 'superseded', 'revoked')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (scope_id, id),
    UNIQUE (scope_id, decision_id, task_id, criterion, teacher_id, revision),
    FOREIGN KEY (scope_id, supersedes_id) REFERENCES assessment_feedback(scope_id, id),
    CHECK (id IS DISTINCT FROM supersedes_id)
);

CREATE TABLE assessment_example_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    feedback_id UUID NOT NULL,
    author_id UUID NOT NULL REFERENCES users(id),
    sanitized_example TEXT NOT NULL CHECK (length(btrim(sanitized_example)) BETWEEN 1 AND 2000),
    rationale_public TEXT NOT NULL CHECK (length(btrim(rationale_public)) BETWEEN 1 AND 1000),
    rule_source_id UUID,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    verdict TEXT NOT NULL DEFAULT 'pending'
        CHECK (verdict IN ('pending', 'approved', 'rejected', 'blocked')),
    reviewer_id UUID REFERENCES users(id),
    reason_code TEXT CHECK (reason_code IS NULL OR length(btrim(reason_code)) BETWEEN 1 AND 64),
    reviewed_at TIMESTAMPTZ,
    published_source_id UUID,
    is_synthetic BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (scope_id, id),
    UNIQUE (scope_id, feedback_id),
    FOREIGN KEY (scope_id, feedback_id) REFERENCES assessment_feedback(scope_id, id),
    FOREIGN KEY (scope_id, rule_source_id) REFERENCES assessment_sources(scope_id, id),
    FOREIGN KEY (scope_id, published_source_id) REFERENCES assessment_sources(scope_id, id),
    CHECK (reviewer_id IS NULL OR reviewer_id <> author_id),
    CHECK ((verdict IN ('approved', 'rejected')) = (reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE TABLE assessment_rag_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_id TEXT NOT NULL CHECK (length(btrim(scope_id)) BETWEEN 1 AND 64),
    actor_id UUID REFERENCES users(id),
    event_type TEXT NOT NULL CHECK (
        event_type IN (
            'source_ingested',
            'feedback_recorded',
            'example_submitted',
            'example_approved',
            'example_rejected',
            'snapshot_created',
            'snapshot_frozen',
            'snapshot_activated',
            'source_revoked',
            'run_queued',
            'run_completed',
            'run_stale',
            'run_cancelled',
            'run_failed'
        )
    ),
    entity_id UUID NOT NULL,
    from_version TEXT CHECK (from_version IS NULL OR length(btrim(from_version)) <= 128),
    to_version TEXT CHECK (to_version IS NULL OR length(btrim(to_version)) <= 128),
    reason_code TEXT CHECK (reason_code IS NULL OR length(btrim(reason_code)) <= 128),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX assessment_rag_events_scope_entity_idx
    ON assessment_rag_events(scope_id, entity_id, created_at DESC);

-- Retrieval-only read projection: exposes only approved/active, non-revoked, non-expired,
-- external-allowed, clean chunks; never exposes assessment_feedback or learner PII.
CREATE VIEW assessment_retrieval_chunks AS
SELECT
    si.snapshot_id,
    ch.id AS chunk_id,
    ch.scope_id,
    ch.source_id,
    src.source_key,
    src.version,
    src.kind,
    src.rubric_version,
    src.priority,
    src.conflict_group,
    src.status,
    src.allow_external,
    src.approved_at,
    src.expires_at,
    src.revoked_at,
    ch.ordinal,
    ch.task_type,
    ch.criterion,
    ch.locale,
    ch.requirement_tags,
    ch.band,
    ch.body,
    ch.offsets,
    ch.prompt_injection_flagged,
    ch.search_vector
FROM assessment_snapshot_items si
JOIN assessment_sources src
    ON src.scope_id = si.scope_id
   AND src.id = si.source_id
JOIN assessment_chunks ch
    ON ch.scope_id = src.scope_id
   AND ch.source_id = src.id
WHERE src.allow_external = TRUE
  AND src.status IN ('approved', 'active')
  AND src.revoked_at IS NULL
  AND (src.expires_at IS NULL OR src.expires_at > CURRENT_TIMESTAMP)
  AND ch.prompt_injection_flagged = FALSE;

-- Least-privilege grants following 0094_placement_evidence.sql.
-- Deliberately omit assessment_feedback and assessment_example_reviews from app_reader.
GRANT SELECT ON assessment_retrieval_chunks, assessment_sources, assessment_chunks,
    assessment_snapshots, assessment_snapshot_items, assessment_rag_runs,
    assessment_rag_ratings, assessment_rag_citations, assessment_rag_events TO app_reader;

GRANT SELECT, INSERT ON assessment_sources, assessment_chunks, assessment_snapshots,
    assessment_snapshot_items, assessment_rag_runs, assessment_rag_ratings,
    assessment_rag_citations, assessment_feedback, assessment_example_reviews,
    assessment_rag_events TO app_writer;

GRANT UPDATE (status, approved_by, approved_at, expires_at, revoked_at, revoke_reason)
    ON assessment_sources TO app_writer;
GRANT UPDATE (status, manifest_hash, benchmark_passed, benchmark_report_hash, activated_by, activated_at)
    ON assessment_snapshots TO app_writer;
GRANT UPDATE (status, lease_token, lease_until, retry_count, latency_ms, total_tokens, estimated_cost_usd, error_code, started_at, completed_at)
    ON assessment_rag_runs TO app_writer;
GRANT UPDATE (state)
    ON assessment_feedback TO app_writer;
GRANT UPDATE (sanitized_example, rationale_public, rule_source_id, revision, verdict, reviewer_id, reason_code, reviewed_at, published_source_id)
    ON assessment_example_reviews TO app_writer;
