CREATE TABLE ai_jobs (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    requested_by UUID NOT NULL REFERENCES users(id),
    task_kind TEXT NOT NULL CHECK (LENGTH(BTRIM(task_kind)) BETWEEN 1 AND 100),
    context_hash TEXT NOT NULL CHECK (LENGTH(BTRIM(context_hash)) BETWEEN 1 AND 128),
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'stale', 'cancelled')),
    provider TEXT NOT NULL DEFAULT 'deterministic_fixture'
        CHECK (LENGTH(BTRIM(provider)) BETWEEN 1 AND 64),
    model TEXT NOT NULL DEFAULT '' CHECK (LENGTH(model) <= 120),
    input_payload JSONB NOT NULL DEFAULT '{}'::JSONB,
    output_payload JSONB,
    error_code TEXT,
    error_message TEXT,
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (id, enrollment_id),
    CHECK (status NOT IN ('queued', 'running') OR finished_at IS NULL)
);
CREATE UNIQUE INDEX ai_jobs_active_dedupe_idx
    ON ai_jobs(enrollment_id, task_kind, context_hash)
    WHERE status IN ('queued', 'running');
CREATE INDEX ai_jobs_enrollment_idx
    ON ai_jobs(enrollment_id, created_at DESC, id DESC);
CREATE INDEX ai_jobs_status_idx
    ON ai_jobs(status, created_at ASC, id ASC)
    WHERE status IN ('queued', 'running');
CREATE INDEX ai_jobs_user_daily_idx
    ON ai_jobs(requested_by, created_at DESC);

CREATE TABLE ai_proposal_decisions (
    id UUID PRIMARY KEY,
    job_id UUID NOT NULL REFERENCES ai_jobs(id),
    decided_by UUID NOT NULL REFERENCES users(id),
    decision TEXT NOT NULL CHECK (decision IN ('accepted', 'accepted_with_edits', 'rejected')),
    target_entity_type TEXT
        CHECK (target_entity_type IS NULL OR LENGTH(BTRIM(target_entity_type)) BETWEEN 1 AND 64),
    target_entity_id UUID,
    applied_payload JSONB,
    reason TEXT NOT NULL DEFAULT '' CHECK (LENGTH(reason) <= 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ai_proposal_decisions_job_idx
    ON ai_proposal_decisions(job_id, created_at DESC, id DESC);
CREATE INDEX ai_proposal_decisions_actor_idx
    ON ai_proposal_decisions(decided_by, created_at DESC, id DESC);

GRANT SELECT ON ai_jobs, ai_proposal_decisions TO app_reader;
GRANT INSERT, UPDATE ON ai_jobs TO app_writer;
GRANT INSERT ON ai_proposal_decisions TO app_writer;
