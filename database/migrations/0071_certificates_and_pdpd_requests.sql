-- F16: Course completion certificates and PDPD/GDPR export & anonymize-delete requests.

CREATE TABLE IF NOT EXISTS course_certificates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    certificate_code TEXT UNIQUE NOT NULL CHECK (char_length(btrim(certificate_code)) BETWEEN 4 AND 64),
    enrollment_id UUID UNIQUE NOT NULL REFERENCES enrollments(id),
    student_id UUID NOT NULL REFERENCES users(id),
    student_name_snapshot TEXT NOT NULL CHECK (char_length(btrim(student_name_snapshot)) BETWEEN 1 AND 120),
    course_title_snapshot TEXT NOT NULL CHECK (char_length(btrim(course_title_snapshot)) BETWEEN 1 AND 200),
    cefr_achieved TEXT NULL CHECK (cefr_achieved IS NULL OR cefr_achieved IN ('Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    issued_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    issued_by UUID NULL REFERENCES users(id),
    r2_pdf_key TEXT NULL CHECK (r2_pdf_key IS NULL OR char_length(btrim(r2_pdf_key)) BETWEEN 1 AND 512),
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS course_certificates_student_idx
    ON course_certificates (student_id, issued_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS privacy_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('export', 'anonymize_delete')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'rejected')),
    export_r2_key TEXT NULL CHECK (export_r2_key IS NULL OR char_length(btrim(export_r2_key)) BETWEEN 1 AND 512),
    export_json JSONB NULL,
    expires_at TIMESTAMPTZ NULL,
    completed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS privacy_requests_user_idx
    ON privacy_requests (user_id, created_at DESC, id DESC);

GRANT SELECT ON course_certificates, privacy_requests TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON course_certificates, privacy_requests TO app_writer;
