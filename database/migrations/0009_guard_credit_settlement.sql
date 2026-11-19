-- Runs after credit_movement_guard, which locks the enrollment and checks the reservation.
CREATE FUNCTION guard_credit_settlement() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    expected_kind TEXT;
BEGIN
    SELECT CASE
        WHEN status IN ('completed', 'no_show') OR (status = 'cancelled' AND cancellation_policy = 'late') THEN 'consume'
        WHEN status = 'cancelled' AND cancellation_policy = 'refundable' THEN 'release'
    END INTO STRICT expected_kind
    FROM lessons WHERE id = NEW.lesson_id FOR SHARE;

    IF NEW.settlement_kind IS DISTINCT FROM expected_kind THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Credit settlement must match the terminal lesson state';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER credit_movement_settlement_guard BEFORE INSERT ON credit_movements
    FOR EACH ROW WHEN (NEW.settlement_kind IS NOT NULL) EXECUTE FUNCTION guard_credit_settlement();
REVOKE ALL ON FUNCTION guard_credit_settlement() FROM PUBLIC;
