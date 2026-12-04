-- PCE Release 3 (Stages 5–6 Adaptive Loop & Competency Reports): Post-module evaluations table,
-- adaptive Module N+1 linkage on curriculum_modules, Stage 6 final report & continuation roadmap
-- references on curriculum_frameworks, indexes, and app_reader/app_writer role grants.

CREATE TABLE IF NOT EXISTS pce_module_evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    framework_id UUID NOT NULL REFERENCES curriculum_frameworks(id) ON DELETE CASCADE,
    module_id UUID NOT NULL REFERENCES curriculum_modules(id) ON DELETE CASCADE,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    package_id UUID NULL REFERENCES learning_packages(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'assigned', 'submitted', 'graded')),
    student_answers_json JSONB NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(student_answers_json) = 'object'),
    skill_scores_json JSONB NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(skill_scores_json) = 'object'),
    overall_score NUMERIC(5,2) NULL
        CHECK (overall_score IS NULL OR (overall_score >= 0 AND overall_score <= 100)),
    achieved_cefr TEXT NULL
        CHECK (achieved_cefr IS NULL OR achieved_cefr IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    mastery_decision TEXT NULL
        CHECK (mastery_decision IS NULL OR mastery_decision IN ('advance', 'reinforce', 'accelerate')),
    adaptation_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(adaptation_summary_json) = 'object'),
    next_module_id UUID NULL REFERENCES curriculum_modules(id) ON DELETE SET NULL,
    teacher_feedback TEXT NULL,
    graded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    submitted_at TIMESTAMPTZ NULL,
    graded_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pce_module_evals_module
    ON pce_module_evaluations (module_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pce_module_evals_enrollment
    ON pce_module_evaluations (enrollment_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pce_module_evals_student
    ON pce_module_evaluations (student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pce_module_evals_package
    ON pce_module_evaluations (package_id)
    WHERE package_id IS NOT NULL;

ALTER TABLE curriculum_modules
    ADD COLUMN IF NOT EXISTS adapted_from_evaluation_id UUID NULL REFERENCES pce_module_evaluations(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS adaptation_notes TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_curriculum_modules_adapted_eval
    ON curriculum_modules (adapted_from_evaluation_id)
    WHERE adapted_from_evaluation_id IS NOT NULL;

ALTER TABLE curriculum_frameworks
    ADD COLUMN IF NOT EXISTS final_report_package_id UUID NULL REFERENCES learning_packages(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS continuation_framework_id UUID NULL REFERENCES curriculum_frameworks(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_curriculum_frameworks_final_report
    ON curriculum_frameworks (final_report_package_id)
    WHERE final_report_package_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_curriculum_frameworks_continuation
    ON curriculum_frameworks (continuation_framework_id)
    WHERE continuation_framework_id IS NOT NULL;

GRANT SELECT ON pce_module_evaluations TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON pce_module_evaluations TO app_writer;
