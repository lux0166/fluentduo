CREATE TABLE payment_credit_lots (
    id UUID PRIMARY KEY,
    payment_id UUID NOT NULL UNIQUE,
    enrollment_id UUID NOT NULL,
    total_units INTEGER NOT NULL CHECK (total_units > 0),
    remaining_units INTEGER NOT NULL CHECK (remaining_units >= 0),
    held_units INTEGER NOT NULL DEFAULT 0 CHECK (held_units >= 0),
    refunded_units INTEGER NOT NULL DEFAULT 0 CHECK (refunded_units >= 0),
    amount_vnd BIGINT NOT NULL CHECK (amount_vnd > 0),
    lot_source TEXT NOT NULL DEFAULT 'confirmed_payment'
        CHECK (lot_source IN ('confirmed_payment', 'legacy_unreconciled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (id, enrollment_id),
    FOREIGN KEY (payment_id, enrollment_id) REFERENCES payment_records(id, enrollment_id),
    CHECK (remaining_units + held_units + refunded_units <= total_units)
);
CREATE INDEX payment_credit_lots_enrollment_idx
    ON payment_credit_lots(enrollment_id, created_at ASC, id ASC);

CREATE FUNCTION guard_payment_credit_lot() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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
    RETURN NEW;
END;
$$;

CREATE TRIGGER payment_credit_lot_guard
    BEFORE INSERT ON payment_credit_lots
    FOR EACH ROW EXECUTE FUNCTION guard_payment_credit_lot();

INSERT INTO payment_credit_lots (
    id,
    payment_id,
    enrollment_id,
    total_units,
    remaining_units,
    held_units,
    refunded_units,
    amount_vnd,
    lot_source,
    created_at
)
SELECT
    gen_random_uuid(),
    p.id,
    p.enrollment_id,
    p.credit_units,
    p.credit_units,
    0,
    0,
    p.amount_vnd,
    'legacy_unreconciled',
    COALESCE(p.confirmed_at, p.created_at)
FROM payment_records p
WHERE p.status = 'confirmed'
  AND NOT EXISTS (
      SELECT 1 FROM payment_credit_lots l WHERE l.payment_id = p.id
  );

CREATE TABLE refund_requests (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    requested_by UUID NOT NULL REFERENCES users(id),
    units INTEGER NOT NULL CHECK (units > 0),
    amount_vnd BIGINT NOT NULL CHECK (amount_vnd >= 0),
    reason TEXT NOT NULL CHECK (LENGTH(BTRIM(reason)) BETWEEN 1 AND 2000),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'reconciliation_required', 'rejected', 'cancelled', 'paid')),
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMPTZ,
    review_note TEXT,
    paid_by UUID REFERENCES users(id),
    paid_at TIMESTAMPTZ,
    payout_reference TEXT UNIQUE CHECK (payout_reference IS NULL OR LENGTH(BTRIM(payout_reference)) > 0),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (id, enrollment_id),
    CHECK (
        (status = 'paid' AND paid_by IS NOT NULL AND paid_at IS NOT NULL AND payout_reference IS NOT NULL)
        OR (status <> 'paid' AND paid_by IS NULL AND paid_at IS NULL AND payout_reference IS NULL)
    ),
    CHECK (
        (status IN ('approved', 'rejected', 'paid') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
        OR (status IN ('reconciliation_required', 'cancelled') AND ((reviewed_by IS NULL AND reviewed_at IS NULL) OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)))
        OR (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL)
    )
);
CREATE INDEX refund_requests_enrollment_idx
    ON refund_requests(enrollment_id, created_at DESC, id DESC);
CREATE INDEX refund_requests_status_idx
    ON refund_requests(status, created_at DESC, id DESC);

CREATE TABLE refund_request_allocations (
    refund_id UUID NOT NULL REFERENCES refund_requests(id),
    lot_id UUID NOT NULL REFERENCES payment_credit_lots(id),
    units INTEGER NOT NULL CHECK (units > 0),
    amount_vnd BIGINT NOT NULL CHECK (amount_vnd >= 0),
    PRIMARY KEY (refund_id, lot_id)
);
CREATE INDEX refund_request_allocations_lot_idx
    ON refund_request_allocations(lot_id);

CREATE FUNCTION guard_refund_allocation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    refund_enrollment UUID;
    lot_enrollment UUID;
BEGIN
    SELECT enrollment_id INTO STRICT refund_enrollment
        FROM refund_requests
        WHERE id = NEW.refund_id
        FOR SHARE;
    SELECT enrollment_id INTO STRICT lot_enrollment
        FROM payment_credit_lots
        WHERE id = NEW.lot_id
        FOR SHARE;
    IF refund_enrollment <> lot_enrollment THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refund allocation lot must belong to the refund enrollment';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER refund_allocation_scope_guard
    BEFORE INSERT ON refund_request_allocations
    FOR EACH ROW EXECUTE FUNCTION guard_refund_allocation();

DO $$
DECLARE
    constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'credit_movements'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%payment_id%'
    LOOP
        EXECUTE format('ALTER TABLE credit_movements DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END;
$$;

ALTER TABLE credit_movements
    ADD COLUMN refund_id UUID REFERENCES refund_requests(id),
    ADD COLUMN refund_action TEXT CHECK (refund_action IN ('hold', 'release', 'paid'));

ALTER TABLE credit_movements
    ADD CONSTRAINT credit_movements_source_check CHECK (
        (payment_id IS NOT NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_id IS NULL AND refund_action IS NULL)
        OR (lesson_id IS NOT NULL AND payment_id IS NULL AND refund_id IS NULL AND refund_action IS NULL)
        OR (refund_id IS NOT NULL AND payment_id IS NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_action IS NOT NULL)
    );

CREATE UNIQUE INDEX credit_one_refund_hold_idx
    ON credit_movements(refund_id)
    WHERE refund_id IS NOT NULL AND refund_action = 'hold';
CREATE UNIQUE INDEX credit_one_refund_settlement_idx
    ON credit_movements(refund_id)
    WHERE refund_id IS NOT NULL AND refund_action IN ('release', 'paid');
CREATE INDEX credit_movements_refund_idx
    ON credit_movements(refund_id, created_at, id)
    WHERE refund_id IS NOT NULL;

CREATE OR REPLACE VIEW credit_entries WITH (security_invoker = true) AS
    SELECT
        c.id,
        COALESCE(l.enrollment_id, p.enrollment_id, r.enrollment_id) AS enrollment_id,
        c.lesson_id,
        c.payment_id,
        CASE
            WHEN c.payment_id IS NOT NULL THEN 'grant'
            WHEN c.refund_id IS NOT NULL THEN 'refund_' || c.refund_action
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
            WHEN c.settlement_kind IS NULL THEN 1
            ELSE -1
        END AS reserved_delta,
        CASE
            WHEN c.settlement_kind = 'consume' THEN 1
            ELSE 0
        END AS consumed_delta,
        c.actor_id,
        c.created_at
    FROM credit_movements c
    LEFT JOIN lessons l ON l.id = c.lesson_id
    LEFT JOIN payment_records p ON p.id = c.payment_id
    LEFT JOIN refund_requests r ON r.id = c.refund_id;

CREATE VIEW credit_ledger_details WITH (security_invoker = true) AS
    SELECT
        c.id,
        COALESCE(l.enrollment_id, p.enrollment_id, r.enrollment_id) AS enrollment_id,
        c.lesson_id,
        c.payment_id,
        c.refund_id,
        c.refund_action,
        CASE
            WHEN c.payment_id IS NOT NULL THEN 'grant'
            WHEN c.refund_id IS NOT NULL THEN 'refund_' || c.refund_action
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
            WHEN c.settlement_kind IS NULL THEN 1
            ELSE -1
        END AS reserved_delta,
        CASE
            WHEN c.settlement_kind = 'consume' THEN 1
            ELSE 0
        END AS consumed_delta,
        c.actor_id,
        c.created_at
    FROM credit_movements c
    LEFT JOIN lessons l ON l.id = c.lesson_id
    LEFT JOIN payment_records p ON p.id = c.payment_id
    LEFT JOIN refund_requests r ON r.id = c.refund_id;

CREATE OR REPLACE FUNCTION guard_credit_movement() RETURNS TRIGGER LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    enrollment UUID;
    source_status TEXT;
    refund_units INTEGER;
    available BIGINT;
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
        ELSIF NOT EXISTS (
            SELECT 1
            FROM credit_movements
            WHERE lesson_id = NEW.lesson_id
              AND payment_id IS NULL
              AND refund_id IS NULL
              AND settlement_kind IS NULL
        ) THEN
            RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Settlement requires a reservation';
        END IF;
    ELSE
        SELECT enrollment_id INTO STRICT enrollment
            FROM refund_requests
            WHERE id = NEW.refund_id;
        PERFORM id FROM enrollments WHERE id = enrollment FOR UPDATE;
        SELECT status, units INTO STRICT source_status, refund_units
            FROM refund_requests
            WHERE id = NEW.refund_id
            FOR SHARE;
        IF NEW.refund_action = 'hold' THEN
            SELECT COALESCE(SUM(available_delta), 0) INTO available
                FROM credit_entries
                WHERE enrollment_id = enrollment;
            IF source_status NOT IN ('pending', 'approved', 'reconciliation_required')
                OR available < refund_units THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Refund hold requires an open refund request and sufficient available credit';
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
    END IF;
    RETURN NEW;
END;
$$;

GRANT SELECT ON payment_credit_lots, refund_requests, refund_request_allocations, credit_entries, credit_ledger_details TO app_reader;
GRANT INSERT, UPDATE ON payment_credit_lots, refund_requests TO app_writer;
GRANT INSERT ON refund_request_allocations TO app_writer;
REVOKE ALL ON FUNCTION guard_payment_credit_lot(), guard_refund_allocation(), guard_credit_movement() FROM PUBLIC;
