ALTER TABLE admission_requests
    ADD COLUMN applicant_password_hash TEXT,
    ADD CONSTRAINT admission_applicant_password_pending CHECK (
        applicant_password_hash IS NULL
        OR (
            kind = 'student'
            AND status IN ('pending', 'needs_information')
            AND applicant_password_hash LIKE '$argon2id$%'
        )
    );
