-- F04: teacher_no_show lesson status, lesson_disputes queue, and dispute credit movements.

ALTER TABLE lessons DROP CONSTRAINT lessons_status_check;
ALTER TABLE lessons ADD CONSTRAINT lessons_status_check
    CHECK (status IN ('scheduled', 'completed', 'no_show', 'teacher_no_show', 'cancelled'));

ALTER TABLE lessons DROP CONSTRAINT lessons_check2;
ALTER TABLE lessons ADD CONSTRAINT lessons_check2 CHECK (
    (status IN ('completed', 'no_show', 'teacher_no_show') AND ended_at IS NOT NULL)
    OR (status NOT IN ('completed', 'no_show', 'teacher_no_show') AND ended_at IS NULL)
);

CREATE TABLE lesson_disputes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id UUID UNIQUE NOT NULL REFERENCES lessons(id),
    raised_by UUID NOT NULL REFERENCES users(id),
    reason_code TEXT NOT NULL
        CHECK (reason_code IN ('teacher_absent', 'technical_issue', 'wrong_attendance', 'short_lesson', 'other')),
    description TEXT NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 4000),
    evidence_urls JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_urls) = 'array'),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'under_review', 'resolved_refund', 'resolved_upheld', 'dismissed')),
    resolution_note TEXT,
    resolved_by UUID REFERENCES users(id),
    resolved_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        (status IN ('resolved_refund', 'resolved_upheld', 'dismissed') AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
        OR (status IN ('open', 'under_review') AND resolved_by IS NULL AND resolved_at IS NULL)
    )
);

CREATE INDEX lesson_disputes_status_created_idx
    ON lesson_disputes(status, created_at DESC, id DESC);
CREATE INDEX lesson_disputes_raised_by_created_idx
    ON lesson_disputes(raised_by, created_at DESC, id DESC);

ALTER TABLE credit_movements
    ADD COLUMN dispute_id UUID UNIQUE NULL REFERENCES lesson_disputes(id),
    ADD COLUMN dispute_action TEXT CHECK (dispute_action IN ('dispute_refund', 'admin_compensation'));

ALTER TABLE credit_movements DROP CONSTRAINT credit_movements_source_check;
ALTER TABLE credit_movements
    ADD CONSTRAINT credit_movements_source_check CHECK (
        (payment_id IS NOT NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_id IS NULL AND refund_action IS NULL AND dispute_id IS NULL AND dispute_action IS NULL)
        OR (lesson_id IS NOT NULL AND payment_id IS NULL AND refund_id IS NULL AND refund_action IS NULL AND dispute_id IS NULL AND dispute_action IS NULL)
        OR (refund_id IS NOT NULL AND payment_id IS NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_action IS NOT NULL AND dispute_id IS NULL AND dispute_action IS NULL)
        OR (dispute_id IS NOT NULL AND payment_id IS NULL AND lesson_id IS NULL AND settlement_kind IS NULL AND refund_id IS NULL AND refund_action IS NULL AND dispute_action IS NOT NULL)
    );

CREATE OR REPLACE VIEW credit_entries WITH (security_invoker = true) AS
    SELECT
        c.id,
        COALESCE(l.enrollment_id, p.enrollment_id, r.enrollment_id, dl.enrollment_id) AS enrollment_id,
        COALESCE(c.lesson_id, d.lesson_id) AS lesson_id,
        c.payment_id,
        CASE
            WHEN c.payment_id IS NOT NULL THEN 'grant'
            WHEN c.refund_id IS NOT NULL THEN 'refund_' || c.refund_action
            WHEN c.dispute_id IS NOT NULL THEN c.dispute_action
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
    LEFT JOIN lessons dl ON dl.id = d.lesson_id;

CREATE OR REPLACE VIEW credit_ledger_details WITH (security_invoker = true) AS
    SELECT
        c.id,
        COALESCE(l.enrollment_id, p.enrollment_id, r.enrollment_id, dl.enrollment_id) AS enrollment_id,
        COALESCE(c.lesson_id, d.lesson_id) AS lesson_id,
        c.payment_id,
        c.refund_id,
        c.refund_action,
        CASE
            WHEN c.payment_id IS NOT NULL THEN 'grant'
            WHEN c.refund_id IS NOT NULL THEN 'refund_' || c.refund_action
            WHEN c.dispute_id IS NOT NULL THEN c.dispute_action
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
        c.dispute_action
    FROM credit_movements c
    LEFT JOIN lessons l ON l.id = c.lesson_id
    LEFT JOIN payment_records p ON p.id = c.payment_id
    LEFT JOIN refund_requests r ON r.id = c.refund_id
    LEFT JOIN lesson_disputes d ON d.id = c.dispute_id
    LEFT JOIN lessons dl ON dl.id = d.lesson_id;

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
    ELSE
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
    END IF;
    RETURN NEW;
END;
$$;

GRANT SELECT ON lesson_disputes, credit_entries, credit_ledger_details TO app_reader;
GRANT SELECT, INSERT, UPDATE ON lesson_disputes TO app_writer;
REVOKE ALL ON FUNCTION guard_credit_movement() FROM PUBLIC;
