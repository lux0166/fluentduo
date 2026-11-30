ALTER TABLE admission_requests
    ADD COLUMN email_verification_expires_at TIMESTAMPTZ,
    ADD CONSTRAINT admission_email_verification_pending CHECK (
        email_verification_expires_at IS NULL
        OR (kind = 'student' AND status = 'pending' AND applicant_password_hash IS NOT NULL)
    );
