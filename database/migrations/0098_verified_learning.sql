-- Additional evidence is advisory. Never update the assessment grade.
CREATE TABLE placement_writing_comparisons (
  attempt_id UUID PRIMARY KEY REFERENCES placement_submissions(attempt_id),
  enrollment_id UUID NOT NULL REFERENCES enrollments(id),
  consent_version INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 1 CHECK(tries BETWEEN 1 AND 2),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  result JSONB CHECK (jsonb_typeof(result)='object'),
  recorded_at TIMESTAMPTZ,
  CHECK ((result IS NULL) = (recorded_at IS NULL))
);
GRANT SELECT, INSERT, UPDATE(result,recorded_at,tries,started_at) ON placement_writing_comparisons TO app_writer;
GRANT SELECT ON placement_writing_comparisons TO app_reader;
