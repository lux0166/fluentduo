-- F11: Credit lot expiry, credit transfers between enrollments of the same student, and ledger support.

ALTER TABLE payment_credit_lots
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS expired_units INTEGER NOT NULL DEFAULT 0 CHECK (expired_units >= 0),
    ADD COLUMN IF NOT EXISTS transferred_units INTEGER NOT NULL DEFAULT 0 CHECK (transferred_units >= 0),
    ADD COLUMN IF NOT EXISTS expiry_reminded_14d_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS expiry_reminded_3d_at TIMESTAMPTZ NULL;

DO $$
DECLARE
    constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'payment_credit_lots'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%remaining_units%'
          AND pg_get_constraintdef(oid) ILIKE '%total_units%'
    LOOP
        EXECUTE format('ALTER TABLE payment_credit_lots DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END;
$$;

ALTER TABLE payment_credit_lots
    ADD CONSTRAINT payment_credit_lots_units_conservation_check
        CHECK (remaining_units + held_units + refunded_units + expired_units + transferred_units <= total_units);

CREATE INDEX IF NOT EXISTS payment_credit_lots_expiry_idx
    ON payment_credit_lots(expires_at)
    WHERE expires_at IS NOT NULL AND remaining_units > 0;

CREATE OR REPLACE FUNCTION guard_payment_credit_lot() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
    rec RECORD;
BEGIN
    SELECT status, credit_units, amount_vnd INTO STRICT rec
        FROM payment_records
        WHERE id = NEW.payment_id
        FOR SHARE;
    IF rec.status <> 'confirmed'
        OR NEW.total_units <> rec.credit_units
        OR NEW.amount_vnd <> rec.amount_vnd THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Credit lot must match a confirmed payment record';
    END IF;
    IF NEW.lot_source = 'legacy_unreconciled'
        AND (NEW.held_units > 0 OR NEW.refunded_units > 0 OR NEW.transferred_units > 0) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Unreconciled legacy credit lot cannot hold, refund, or transfer units';
    END IF;
    IF NEW.expired_units <> 0 OR NEW.transferred_units <> 0 THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'New credit lot cannot start with expired or transferred units';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION guard_payment_credit_lot_update() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    IF (
        NEW.id, NEW.payment_id, NEW.enrollment_id, NEW.total_units,
        NEW.amount_vnd, NEW.created_at
    ) IS DISTINCT FROM (
        OLD.id, OLD.payment_id, OLD.enrollment_id, OLD.total_units,
        OLD.amount_vnd, OLD.created_at
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Credit lot snapshot fields are immutable';
    END IF;

    IF OLD.lot_source = 'confirmed_payment' AND NEW.lot_source <> 'confirmed_payment' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Verified credit lot cannot be downgraded to legacy_unreconciled';
    END IF;

    IF NEW.lot_source = 'legacy_unreconciled'
        AND (NEW.held_units > 0 OR NEW.refunded_units > 0 OR NEW.transferred_units > 0) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Unreconciled legacy credit lot cannot hold, refund, or transfer units';
    END IF;

    IF NEW.refunded_units < OLD.refunded_units
        OR NEW.expired_units < OLD.expired_units
        OR NEW.transferred_units < OLD.transferred_units THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Credit lot terminal unit counters cannot decrease';
    END IF;

    IF (NEW.remaining_units + NEW.held_units + NEW.refunded_units + NEW.expired_units + NEW.transferred_units)
        <> (OLD.remaining_units + OLD.held_units + OLD.refunded_units + OLD.expired_units + OLD.transferred_units) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Credit lot unit conservation violated';
    END IF;

    IF NEW.refunded_units > OLD.refunded_units AND (
        NEW.remaining_units <> OLD.remaining_units
        OR NEW.expired_units <> OLD.expired_units
        OR NEW.transferred_units <> OLD.transferred_units
        OR (OLD.held_units - NEW.held_units) <> (NEW.refunded_units - OLD.refunded_units)
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refunded credit lot units must settle from held units';
    END IF;

    IF NEW.expired_units > OLD.expired_units AND (
        NEW.held_units <> OLD.held_units
        OR NEW.refunded_units <> OLD.refunded_units
        OR NEW.transferred_units <> OLD.transferred_units
        OR (OLD.remaining_units - NEW.remaining_units) <> (NEW.expired_units - OLD.expired_units)
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Expired credit lot units must deduct from remaining units';
    END IF;

    IF NEW.transferred_units > OLD.transferred_units AND (
        NEW.held_units <> OLD.held_units
        OR NEW.refunded_units <> OLD.refunded_units
        OR NEW.expired_units <> OLD.expired_units
        OR (OLD.remaining_units - NEW.remaining_units) <> (NEW.transferred_units - OLD.transferred_units)
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Transferred credit lot units must deduct from remaining units';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TABLE credit_lot_expiries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lot_id UUID NOT NULL REFERENCES payment_credit_lots(id),
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    units INTEGER NOT NULL CHECK (units > 0),
    expired_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX credit_lot_expiries_lot_idx
    ON credit_lot_expiries(lot_id, expired_at DESC, id DESC);
CREATE INDEX credit_lot_expiries_enrollment_idx
    ON credit_lot_expiries(enrollment_id, expired_at DESC, id DESC);

CREATE TABLE credit_transfers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES users(id),
    from_enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    to_enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    units INTEGER NOT NULL CHECK (units > 0),
    amount_vnd BIGINT NOT NULL DEFAULT 0 CHECK (amount_vnd >= 0),
    reason TEXT NOT NULL CHECK (LENGTH(BTRIM(reason)) BETWEEN 1 AND 1000),
    actor_id UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (from_enrollment_id <> to_enrollment_id)
);
CREATE INDEX credit_transfers_student_idx
    ON credit_transfers(student_id, created_at DESC, id DESC);
CREATE INDEX credit_transfers_from_idx
    ON credit_transfers(from_enrollment_id, created_at DESC, id DESC);
CREATE INDEX credit_transfers_to_idx
    ON credit_transfers(to_enrollment_id, created_at DESC, id DESC);

CREATE TABLE credit_transfer_allocations (
    transfer_id UUID NOT NULL REFERENCES credit_transfers(id),
    lot_id UUID NOT NULL REFERENCES payment_credit_lots(id),
    units INTEGER NOT NULL CHECK (units > 0),
    amount_vnd BIGINT NOT NULL DEFAULT 0 CHECK (amount_vnd >= 0),
    PRIMARY KEY (transfer_id, lot_id)
);

ALTER TABLE credit_movements
    ADD COLUMN expiry_id UUID UNIQUE NULL REFERENCES credit_lot_expiries(id),
    ADD COLUMN transfer_id UUID NULL REFERENCES credit_transfers(id),
    ADD COLUMN transfer_direction TEXT NULL CHECK (transfer_direction IN ('out', 'in'));

CREATE UNIQUE INDEX credit_one_transfer_direction_idx
    ON credit_movements(transfer_id, transfer_direction)
    WHERE transfer_id IS NOT NULL;
CREATE INDEX credit_movements_transfer_idx
    ON credit_movements(transfer_id, created_at, id)
    WHERE transfer_id IS NOT NULL;

ALTER TABLE credit_movements DROP CONSTRAINT credit_movements_source_check;
ALTER TABLE credit_movements
    ADD CONSTRAINT credit_movements_source_check CHECK (
        (payment_id IS NOT NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_id IS NULL AND refund_action IS NULL AND dispute_id IS NULL AND dispute_action IS NULL AND expiry_id IS NULL AND transfer_id IS NULL AND transfer_direction IS NULL)
        OR (lesson_id IS NOT NULL AND payment_id IS NULL AND refund_id IS NULL AND refund_action IS NULL AND dispute_id IS NULL AND dispute_action IS NULL AND expiry_id IS NULL AND transfer_id IS NULL AND transfer_direction IS NULL)
        OR (refund_id IS NOT NULL AND payment_id IS NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_action IS NOT NULL AND dispute_id IS NULL AND dispute_action IS NULL AND expiry_id IS NULL AND transfer_id IS NULL AND transfer_direction IS NULL)
        OR (dispute_id IS NOT NULL AND payment_id IS NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_id IS NULL AND refund_action IS NULL AND dispute_action IS NOT NULL AND expiry_id IS NULL AND transfer_id IS NULL AND transfer_direction IS NULL)
        OR (expiry_id IS NOT NULL AND payment_id IS NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_id IS NULL AND refund_action IS NULL AND dispute_id IS NULL AND dispute_action IS NULL AND transfer_id IS NULL AND transfer_direction IS NULL)
        OR (transfer_id IS NOT NULL AND transfer_direction IS NOT NULL AND payment_id IS NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_id IS NULL AND refund_action IS NULL AND dispute_id IS NULL AND dispute_action IS NULL AND expiry_id IS NULL)
    );

CREATE OR REPLACE VIEW credit_entries WITH (security_invoker = true) AS
    SELECT
        c.id,
        COALESCE(
            l.enrollment_id,
            p.enrollment_id,
            r.enrollment_id,
            dl.enrollment_id,
            ex.enrollment_id,
            CASE
                WHEN c.transfer_direction = 'out' THEN tr.from_enrollment_id
                WHEN c.transfer_direction = 'in' THEN tr.to_enrollment_id
            END
        ) AS enrollment_id,
        COALESCE(c.lesson_id, d.lesson_id) AS lesson_id,
        c.payment_id,
        CASE
            WHEN c.payment_id IS NOT NULL THEN 'grant'
            WHEN c.refund_id IS NOT NULL THEN 'refund_' || c.refund_action
            WHEN c.dispute_id IS NOT NULL THEN c.dispute_action
            WHEN c.expiry_id IS NOT NULL THEN 'expiry'
            WHEN c.transfer_id IS NOT NULL THEN
                CASE WHEN c.transfer_direction = 'out' THEN 'transfer_out' ELSE 'transfer_in' END
            WHEN c.settlement_kind IS NULL THEN 'reserve'
            ELSE c.settlement_kind
        END AS kind,
        CASE
            WHEN c.payment_id IS NOT NULL THEN p.credit_units
            WHEN c.refund_id IS NOT NULL THEN
                CASE
                    WHEN c.refund_action = 'hold' THEN -r.units
                    WHEN c.refund_action = 'release' THEN r.units
                    ELSE 0
                END
            WHEN c.dispute_id IS NOT NULL THEN 1
            WHEN c.expiry_id IS NOT NULL THEN -ex.units
            WHEN c.transfer_id IS NOT NULL THEN
                CASE WHEN c.transfer_direction = 'out' THEN -tr.units ELSE tr.units END
            WHEN c.settlement_kind IS NULL THEN -1
            WHEN c.settlement_kind = 'release' THEN 1
            ELSE 0
        END AS available_delta,
        CASE
            WHEN c.payment_id IS NOT NULL THEN 0
            WHEN c.refund_id IS NOT NULL THEN
                CASE
                    WHEN c.refund_action = 'hold' THEN r.units
                    ELSE -r.units
                END
            WHEN c.dispute_id IS NOT NULL THEN
                CASE
                    WHEN c.dispute_action = 'dispute_refund'
                        AND NOT EXISTS (
                            SELECT 1
                            FROM credit_movements cm
                            WHERE cm.lesson_id = d.lesson_id
                              AND cm.settlement_kind = 'consume'
                        ) THEN -1
                    ELSE 0
                END
            WHEN c.expiry_id IS NOT NULL OR c.transfer_id IS NOT NULL THEN 0
            WHEN c.settlement_kind IS NULL THEN 1
            ELSE -1
        END AS reserved_delta,
        CASE
            WHEN c.settlement_kind = 'consume' THEN 1
            WHEN c.dispute_id IS NOT NULL
                AND c.dispute_action = 'dispute_refund'
                AND EXISTS (
                    SELECT 1
                    FROM credit_movements cm
                    WHERE cm.lesson_id = d.lesson_id
                      AND cm.settlement_kind = 'consume'
                ) THEN -1
            ELSE 0
        END AS consumed_delta,
        c.actor_id,
        c.created_at
    FROM credit_movements c
    LEFT JOIN lessons l ON l.id = c.lesson_id
    LEFT JOIN payment_records p ON p.id = c.payment_id
    LEFT JOIN refund_requests r ON r.id = c.refund_id
    LEFT JOIN lesson_disputes d ON d.id = c.dispute_id
    LEFT JOIN lessons dl ON dl.id = d.lesson_id
    LEFT JOIN credit_lot_expiries ex ON ex.id = c.expiry_id
    LEFT JOIN credit_transfers tr ON tr.id = c.transfer_id;

CREATE OR REPLACE VIEW credit_ledger_details WITH (security_invoker = true) AS
    SELECT
        c.id,
        COALESCE(
            l.enrollment_id,
            p.enrollment_id,
            r.enrollment_id,
            dl.enrollment_id,
            ex.enrollment_id,
            CASE
                WHEN c.transfer_direction = 'out' THEN tr.from_enrollment_id
                WHEN c.transfer_direction = 'in' THEN tr.to_enrollment_id
            END
        ) AS enrollment_id,
        COALESCE(c.lesson_id, d.lesson_id) AS lesson_id,
        c.payment_id,
        c.refund_id,
        c.refund_action,
        CASE
            WHEN c.payment_id IS NOT NULL THEN 'grant'
            WHEN c.refund_id IS NOT NULL THEN 'refund_' || c.refund_action
            WHEN c.dispute_id IS NOT NULL THEN c.dispute_action
            WHEN c.expiry_id IS NOT NULL THEN 'expiry'
            WHEN c.transfer_id IS NOT NULL THEN
                CASE WHEN c.transfer_direction = 'out' THEN 'transfer_out' ELSE 'transfer_in' END
            WHEN c.settlement_kind IS NULL THEN 'reserve'
            ELSE c.settlement_kind
        END AS kind,
        CASE
            WHEN c.payment_id IS NOT NULL THEN p.credit_units
            WHEN c.refund_id IS NOT NULL THEN
                CASE
                    WHEN c.refund_action = 'hold' THEN -r.units
                    WHEN c.refund_action = 'release' THEN r.units
                    ELSE 0
                END
            WHEN c.dispute_id IS NOT NULL THEN 1
            WHEN c.expiry_id IS NOT NULL THEN -ex.units
            WHEN c.transfer_id IS NOT NULL THEN
                CASE WHEN c.transfer_direction = 'out' THEN -tr.units ELSE tr.units END
            WHEN c.settlement_kind IS NULL THEN -1
            WHEN c.settlement_kind = 'release' THEN 1
            ELSE 0
        END AS available_delta,
        CASE
            WHEN c.payment_id IS NOT NULL THEN 0
            WHEN c.refund_id IS NOT NULL THEN
                CASE
                    WHEN c.refund_action = 'hold' THEN r.units
                    ELSE -r.units
                END
            WHEN c.dispute_id IS NOT NULL THEN
                CASE
                    WHEN c.dispute_action = 'dispute_refund'
                        AND NOT EXISTS (
                            SELECT 1
                            FROM credit_movements cm
                            WHERE cm.lesson_id = d.lesson_id
                              AND cm.settlement_kind = 'consume'
                        ) THEN -1
                    ELSE 0
                END
            WHEN c.expiry_id IS NOT NULL OR c.transfer_id IS NOT NULL THEN 0
            WHEN c.settlement_kind IS NULL THEN 1
            ELSE -1
        END AS reserved_delta,
        CASE
            WHEN c.settlement_kind = 'consume' THEN 1
            WHEN c.dispute_id IS NOT NULL
                AND c.dispute_action = 'dispute_refund'
                AND EXISTS (
                    SELECT 1
                    FROM credit_movements cm
                    WHERE cm.lesson_id = d.lesson_id
                      AND cm.settlement_kind = 'consume'
                ) THEN -1
            ELSE 0
        END AS consumed_delta,
        c.actor_id,
        c.created_at,
        c.dispute_id,
        c.dispute_action,
        c.expiry_id,
        c.transfer_id,
        c.transfer_direction
    FROM credit_movements c
    LEFT JOIN lessons l ON l.id = c.lesson_id
    LEFT JOIN payment_records p ON p.id = c.payment_id
    LEFT JOIN refund_requests r ON r.id = c.refund_id
    LEFT JOIN lesson_disputes d ON d.id = c.dispute_id
    LEFT JOIN lessons dl ON dl.id = d.lesson_id
    LEFT JOIN credit_lot_expiries ex ON ex.id = c.expiry_id
    LEFT JOIN credit_transfers tr ON tr.id = c.transfer_id;

CREATE OR REPLACE FUNCTION guard_credit_movement() RETURNS TRIGGER
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public AS $$
DECLARE
    enrollment UUID;
    source_status TEXT;
    refund_units INTEGER;
    refund_amount BIGINT;
    allocated_units INTEGER;
    allocated_amount BIGINT;
    available BIGINT;
    d_lesson_id UUID;
    d_status TEXT;
    ex_units INTEGER;
    tr_from UUID;
    tr_to UUID;
    tr_units INTEGER;
    tr_student UUID;
    from_student UUID;
    to_student UUID;
    lock_id UUID;
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = '0A000', MESSAGE = 'Ledger writes require READ COMMITTED';
    END IF;
    IF NEW.payment_id IS NOT NULL THEN
        SELECT enrollment_id, status INTO STRICT enrollment, source_status
            FROM payment_records
            WHERE id = NEW.payment_id
            FOR SHARE;
        IF source_status <> 'confirmed' THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Credit grant requires a confirmed payment';
        END IF;
    ELSIF NEW.lesson_id IS NOT NULL THEN
        SELECT enrollment_id, status INTO STRICT enrollment, source_status
            FROM lessons
            WHERE id = NEW.lesson_id;
        PERFORM id FROM enrollments WHERE id = enrollment FOR UPDATE;
        IF NEW.settlement_kind IS NULL THEN
            SELECT COALESCE(SUM(available_delta), 0) INTO available
                FROM credit_entries
                WHERE enrollment_id = enrollment;
            IF source_status <> 'scheduled' OR available < 1 THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Reservation requires a scheduled lesson and available credit';
            END IF;
        ELSE
            IF NOT EXISTS (
                SELECT 1
                FROM credit_movements
                WHERE lesson_id = NEW.lesson_id
                  AND payment_id IS NULL
                  AND refund_id IS NULL
                  AND dispute_id IS NULL
                  AND expiry_id IS NULL
                  AND transfer_id IS NULL
                  AND settlement_kind IS NULL
            ) THEN
                RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Settlement requires a reservation';
            END IF;
            IF EXISTS (
                SELECT 1
                FROM credit_movements cm
                JOIN lesson_disputes d ON d.id = cm.dispute_id
                WHERE d.lesson_id = NEW.lesson_id
                  AND cm.dispute_action = 'dispute_refund'
            ) THEN
                RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Lesson reservation already refunded by dispute';
            END IF;
        END IF;
    ELSIF NEW.refund_id IS NOT NULL THEN
        SELECT enrollment_id INTO STRICT enrollment
            FROM refund_requests
            WHERE id = NEW.refund_id;
        PERFORM id FROM enrollments WHERE id = enrollment FOR UPDATE;
        SELECT status, units, amount_vnd INTO STRICT source_status, refund_units, refund_amount
            FROM refund_requests
            WHERE id = NEW.refund_id
            FOR SHARE;
        IF NEW.refund_action = 'hold' THEN
            SELECT COALESCE(SUM(available_delta), 0) INTO available
                FROM credit_entries
                WHERE enrollment_id = enrollment;
            SELECT COALESCE(SUM(units), 0)::INTEGER, COALESCE(SUM(amount_vnd), 0)::BIGINT
                INTO allocated_units, allocated_amount
                FROM refund_request_allocations
                WHERE refund_id = NEW.refund_id;
            IF source_status NOT IN ('pending', 'approved', 'reconciliation_required')
                OR available < refund_units
                OR allocated_units <> refund_units
                OR allocated_amount <> refund_amount THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Refund hold requires matching lot allocations and sufficient available credit';
            END IF;
        ELSE
            IF NOT EXISTS (
                SELECT 1
                FROM credit_movements
                WHERE refund_id = NEW.refund_id
                  AND refund_action = 'hold'
            ) THEN
                RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Refund settlement requires an active hold';
            END IF;
            IF NEW.refund_action = 'release' AND source_status NOT IN ('rejected', 'cancelled') THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Refund release requires a rejected or cancelled refund request';
            END IF;
            IF NEW.refund_action = 'paid' AND source_status <> 'paid' THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Refund payout requires a paid refund request';
            END IF;
        END IF;
    ELSIF NEW.dispute_id IS NOT NULL THEN
        SELECT d.lesson_id, l.enrollment_id INTO STRICT d_lesson_id, enrollment
            FROM lesson_disputes d
            JOIN lessons l ON l.id = d.lesson_id
            WHERE d.id = NEW.dispute_id;
        PERFORM id FROM enrollments WHERE id = enrollment FOR UPDATE;
        SELECT status INTO STRICT source_status
            FROM lessons
            WHERE id = d_lesson_id
            FOR SHARE;
        SELECT status INTO STRICT d_status
            FROM lesson_disputes
            WHERE id = NEW.dispute_id
            FOR SHARE;
        IF d_status <> 'resolved_refund' THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Dispute credit movement requires a resolved_refund dispute';
        END IF;
        IF NEW.dispute_action = 'dispute_refund' THEN
            IF source_status NOT IN ('teacher_no_show', 'cancelled') THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Dispute refund requires lesson status teacher_no_show or cancelled';
            END IF;
            IF NOT EXISTS (
                SELECT 1
                FROM credit_movements cm
                WHERE cm.lesson_id = d_lesson_id
                  AND cm.payment_id IS NULL
                  AND cm.refund_id IS NULL
                  AND cm.dispute_id IS NULL
                  AND cm.expiry_id IS NULL
                  AND cm.transfer_id IS NULL
                  AND cm.settlement_kind IS NULL
            ) THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Dispute refund requires an existing lesson reservation';
            END IF;
            IF EXISTS (
                SELECT 1
                FROM credit_movements cm
                WHERE cm.lesson_id = d_lesson_id
                  AND cm.settlement_kind = 'release'
            ) THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Dispute refund cannot follow an existing lesson release';
            END IF;
        END IF;
    ELSIF NEW.expiry_id IS NOT NULL THEN
        SELECT enrollment_id, units INTO STRICT enrollment, ex_units
            FROM credit_lot_expiries
            WHERE id = NEW.expiry_id;
        PERFORM id FROM enrollments WHERE id = enrollment FOR UPDATE;
        SELECT COALESCE(SUM(available_delta), 0) INTO available
            FROM credit_entries
            WHERE enrollment_id = enrollment;
        IF available < ex_units THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Credit expiry requires sufficient available credit';
        END IF;
    ELSE
        SELECT from_enrollment_id, to_enrollment_id, units, student_id
            INTO STRICT tr_from, tr_to, tr_units, tr_student
            FROM credit_transfers
            WHERE id = NEW.transfer_id;
        FOR lock_id IN
            SELECT id FROM enrollments WHERE id IN (tr_from, tr_to) ORDER BY id FOR UPDATE
        LOOP
        END LOOP;
        SELECT student_id INTO STRICT from_student FROM enrollments WHERE id = tr_from;
        SELECT student_id INTO STRICT to_student FROM enrollments WHERE id = tr_to;
        IF from_student <> tr_student OR to_student <> tr_student THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Credit transfer enrollments must belong to the same student';
        END IF;
        IF NEW.transfer_direction = 'out' THEN
            SELECT COALESCE(SUM(available_delta), 0) INTO available
                FROM credit_entries
                WHERE enrollment_id = tr_from;
            IF available < tr_units THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Credit transfer requires sufficient available credit';
            END IF;
        ELSE
            IF NOT EXISTS (
                SELECT 1
                FROM credit_movements
                WHERE transfer_id = NEW.transfer_id
                  AND transfer_direction = 'out'
            ) THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Credit transfer_in requires a matching transfer_out movement';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

GRANT SELECT ON credit_lot_expiries, credit_transfers, credit_transfer_allocations, credit_entries, credit_ledger_details TO app_reader;
GRANT SELECT, INSERT ON credit_lot_expiries, credit_transfers, credit_transfer_allocations TO app_writer;
REVOKE ALL ON FUNCTION guard_credit_movement(), guard_payment_credit_lot(), guard_payment_credit_lot_update() FROM PUBLIC;
