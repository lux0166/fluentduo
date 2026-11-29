ALTER TABLE enrollment_requests
    DROP CONSTRAINT enrollment_requests_status_check,
    ADD CONSTRAINT enrollment_requests_status_check
        CHECK (status IN ('pending', 'needs_change', 'approved', 'withdrawn'));
