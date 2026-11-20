CREATE TABLE learning_plan_adaptations (
    plan_id UUID PRIMARY KEY REFERENCES learning_plans(id),
    source_plan_id UUID NOT NULL REFERENCES learning_plans(id),
    mode TEXT NOT NULL CHECK (mode IN ('pace_delay', 'skill_gap', 'accelerated')),
    shift_days INTEGER NOT NULL DEFAULT 0 CHECK (shift_days BETWEEN -180 AND 365),
    focus_skill TEXT CHECK (focus_skill IN ('listening', 'speaking', 'reading', 'writing')),
    reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
    created_by UUID NOT NULL REFERENCES teacher_profiles(user_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (plan_id <> source_plan_id)
);

CREATE INDEX learning_plan_adaptations_source_idx
    ON learning_plan_adaptations (source_plan_id);

GRANT SELECT ON learning_plan_adaptations TO app_reader;
GRANT INSERT ON learning_plan_adaptations TO app_writer;
