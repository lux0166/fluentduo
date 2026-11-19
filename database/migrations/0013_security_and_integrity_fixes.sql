-- Security & domain integrity fixes: session CSRF nonces + retention cleanup, distinct enrollment participants, and immutable voided payments.
ALTER TABLE sessions ADD COLUMN csrf_nonce TEXT;
CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);
GRANT DELETE ON sessions TO app_writer;

ALTER TABLE enrollments ADD CONSTRAINT enrollments_distinct_participants CHECK (student_id <> mentor_id);

CREATE OR REPLACE FUNCTION guard_confirmed_payment() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status IN ('confirmed', 'voided') AND NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Confirmed or voided payment is immutable';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION guard_confirmed_payment() FROM PUBLIC;
