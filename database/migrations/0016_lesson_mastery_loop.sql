CREATE TABLE lesson_agendas (
    lesson_id UUID PRIMARY KEY REFERENCES lessons(id),
    focus_prompt TEXT NOT NULL DEFAULT '' CHECK (length(focus_prompt) <= 2000),
    warmup_tasks TEXT NOT NULL DEFAULT '' CHECK (length(warmup_tasks) <= 2000),
    student_questions TEXT NOT NULL DEFAULT '' CHECK (length(student_questions) <= 2000),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE lesson_error_items (
    id UUID PRIMARY KEY,
    lesson_id UUID NOT NULL REFERENCES lesson_notes(lesson_id) ON DELETE CASCADE,
    sequence_no INTEGER NOT NULL CHECK (sequence_no BETWEEN 1 AND 20),
    category TEXT NOT NULL CHECK (category IN ('pronunciation', 'grammar', 'vocabulary', 'fluency')),
    learner_expression TEXT NOT NULL CHECK (length(btrim(learner_expression)) BETWEEN 1 AND 1000),
    corrected_expression TEXT NOT NULL CHECK (length(btrim(corrected_expression)) BETWEEN 1 AND 1000),
    explanation TEXT NOT NULL DEFAULT '' CHECK (length(explanation) <= 2000),
    UNIQUE (lesson_id, sequence_no)
);

CREATE TABLE lesson_takeaways (
    id UUID PRIMARY KEY,
    lesson_id UUID NOT NULL REFERENCES lesson_notes(lesson_id) ON DELETE CASCADE,
    sequence_no INTEGER NOT NULL CHECK (sequence_no BETWEEN 1 AND 20),
    phrase TEXT NOT NULL CHECK (length(btrim(phrase)) BETWEEN 1 AND 1000),
    usage_note TEXT NOT NULL DEFAULT '' CHECK (length(usage_note) <= 2000),
    UNIQUE (lesson_id, sequence_no)
);

ALTER TABLE assignments
    ADD COLUMN focus_skill TEXT CHECK (focus_skill IN ('listening', 'speaking', 'reading', 'writing'));

CREATE OR REPLACE VIEW assignment_details WITH (security_invoker = true) AS
    SELECT a.id, a.enrollment_id, al.lesson_id, a.teacher_id, a.title,
        a.instructions, a.due_at, a.version, a.created_at, a.focus_skill
    FROM assignments a LEFT JOIN assignment_lessons al ON al.assignment_id = a.id;

GRANT SELECT ON lesson_agendas, lesson_error_items, lesson_takeaways, assignment_details TO app_reader;
GRANT INSERT, UPDATE ON lesson_agendas TO app_writer;
GRANT INSERT, UPDATE, DELETE ON lesson_error_items, lesson_takeaways TO app_writer;
