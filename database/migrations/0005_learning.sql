CREATE TABLE learning_plans (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    author_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    revision INTEGER NOT NULL CHECK (revision > 0),
    goal TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'published', 'retired')),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (enrollment_id, revision),
    CHECK (status = 'draft' OR published_at IS NOT NULL)
);
CREATE UNIQUE INDEX one_published_plan_idx
    ON learning_plans(enrollment_id) WHERE status = 'published';

CREATE TABLE learning_plan_items (
    id UUID PRIMARY KEY,
    plan_id UUID NOT NULL REFERENCES learning_plans(id),
    sequence_no INTEGER NOT NULL CHECK (sequence_no > 0),
    skill TEXT NOT NULL CHECK (skill IN ('listening', 'speaking', 'reading', 'writing')),
    objective TEXT NOT NULL,
    target_score NUMERIC(5, 2) CHECK (target_score BETWEEN 0 AND 100),
    target_date DATE,
    UNIQUE (plan_id, sequence_no)
);

CREATE TABLE assessments (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    lesson_id UUID,
    assessor_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    rubric_version TEXT NOT NULL DEFAULT 'internal-v1',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    assessed_at TIMESTAMPTZ NOT NULL,
    published_at TIMESTAMPTZ,
    supersedes_id UUID UNIQUE,
    correction_reason TEXT,
    comment TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (id, enrollment_id),
    FOREIGN KEY (lesson_id, enrollment_id) REFERENCES lessons(id, enrollment_id),
    FOREIGN KEY (supersedes_id, enrollment_id) REFERENCES assessments(id, enrollment_id),
    CHECK (supersedes_id IS NULL OR supersedes_id <> id),
    CHECK (supersedes_id IS NULL OR correction_reason IS NOT NULL),
    CHECK ((status = 'draft' AND published_at IS NULL)
        OR (status = 'published' AND published_at IS NOT NULL))
);
CREATE INDEX assessments_progress_idx
    ON assessments(enrollment_id, rubric_version, assessed_at, id)
    WHERE status = 'published';

CREATE TABLE assessment_scores (
    assessment_id UUID NOT NULL REFERENCES assessments(id),
    skill TEXT NOT NULL CHECK (skill IN ('listening', 'speaking', 'reading', 'writing')),
    score NUMERIC(5, 2) NOT NULL CHECK (score BETWEEN 0 AND 100),
    rationale TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (assessment_id, skill)
);

CREATE TABLE assignments (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    lesson_id UUID,
    teacher_id UUID NOT NULL REFERENCES teacher_profiles(user_id),
    title TEXT NOT NULL,
    instructions TEXT NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (lesson_id, enrollment_id) REFERENCES lessons(id, enrollment_id),
    CHECK (due_at > created_at)
);
CREATE INDEX assignments_enrollment_due_idx ON assignments(enrollment_id, due_at);

CREATE TABLE submissions (
    id UUID PRIMARY KEY,
    assignment_id UUID NOT NULL UNIQUE REFERENCES assignments(id),
    student_id UUID NOT NULL REFERENCES student_profiles(user_id),
    answer_text TEXT NOT NULL,
    answer_url TEXT,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewer_id UUID REFERENCES teacher_profiles(user_id),
    reviewed_at TIMESTAMPTZ,
    score NUMERIC(5, 2) CHECK (score BETWEEN 0 AND 100),
    feedback TEXT,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    CHECK ((reviewer_id IS NULL AND reviewed_at IS NULL AND score IS NULL)
        OR (reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL AND score IS NOT NULL))
);

GRANT SELECT ON learning_plans, learning_plan_items, assessments, assessment_scores, assignments, submissions TO app_reader;
GRANT INSERT, UPDATE ON learning_plans, learning_plan_items, assessments, assessment_scores, assignments, submissions TO app_writer;
GRANT DELETE ON learning_plan_items, assessment_scores TO app_writer;
