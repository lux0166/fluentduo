-- Deep PostgreSQL invariants for Rubrics, Billing/Orders/Webhooks, Refunds/Credit Lots,
-- AI Proposal Decisions, Worker Leases, and Per-Enrollment AI Consents.

-- ============================================================================
-- 1. Rubric Deep Invariants (Immutability, Identity Lock, Task & Aggregate Checks)
-- ============================================================================

CREATE FUNCTION guard_assessment_criterion_score_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_parent RECORD;
    v_rule TEXT;
    v_skill TEXT;
    v_task_code TEXT;
BEGIN
    SELECT a.id, a.status, a.rubric_version
        INTO STRICT v_parent
        FROM assessments a
        WHERE a.id = COALESCE(NEW.assessment_id, OLD.assessment_id)
        FOR UPDATE;

    IF v_parent.status <> 'draft' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Published criterion scores are immutable';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' AND (
        NEW.assessment_id IS DISTINCT FROM OLD.assessment_id
        OR NEW.criterion_id IS DISTINCT FROM OLD.criterion_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Rubric criterion identity is immutable';
    END IF;

    SELECT d.aggregation_rule INTO STRICT v_rule
        FROM rubric_definitions d
        WHERE d.version = v_parent.rubric_version;

    IF v_rule = 'direct_skill' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Direct-skill rubrics do not accept criterion scores';
    END IF;

    SELECT rc.skill, rc.task_code INTO STRICT v_skill, v_task_code
        FROM rubric_criteria rc
        WHERE rc.id = NEW.criterion_id;

    IF EXISTS (
        SELECT 1
        FROM assessment_criterion_scores acs
        JOIN rubric_criteria rc ON rc.id = acs.criterion_id
        WHERE acs.assessment_id = NEW.assessment_id
          AND rc.skill = v_skill
          AND rc.task_code <> v_task_code
          AND acs.criterion_id <> NEW.criterion_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Mixed rubric tasks for the same skill are not allowed';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assessment_criterion_scores_immutable_guard
    BEFORE INSERT OR UPDATE OR DELETE ON assessment_criterion_scores
    FOR EACH ROW EXECUTE FUNCTION guard_assessment_criterion_score_immutable();

CREATE FUNCTION guard_assessment_rubric_publication() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_rule TEXT;
    v_skill TEXT;
    v_skill_count INTEGER;
    v_task_count INTEGER;
    v_chosen_task TEXT;
    v_expected_criteria INTEGER;
    v_actual_criteria INTEGER;
    v_avg NUMERIC;
    v_expected_score NUMERIC;
    v_stored_score NUMERIC;
BEGIN
    IF OLD.status = 'published' AND (
        NEW.status IS DISTINCT FROM OLD.status
        OR NEW.rubric_version IS DISTINCT FROM OLD.rubric_version
        OR NEW.enrollment_id IS DISTINCT FROM OLD.enrollment_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Published assessment status and rubric are immutable';
    END IF;

    IF OLD.status = 'draft' AND NEW.status = 'published' THEN
        SELECT COUNT(DISTINCT skill)::INTEGER INTO v_skill_count
            FROM assessment_scores
            WHERE assessment_id = NEW.id
              AND skill IN ('listening', 'speaking', 'reading', 'writing');
        IF v_skill_count <> 4 THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Assessment publication requires all four skills';
        END IF;

        SELECT d.aggregation_rule INTO STRICT v_rule
            FROM rubric_definitions d
            WHERE d.version = NEW.rubric_version;

        IF v_rule <> 'direct_skill' THEN
            FOREACH v_skill IN ARRAY ARRAY['listening', 'speaking', 'reading', 'writing']
            LOOP
                SELECT COUNT(DISTINCT rc.task_code)::INTEGER, MIN(rc.task_code)
                    INTO v_task_count, v_chosen_task
                    FROM assessment_criterion_scores acs
                    JOIN rubric_criteria rc ON rc.id = acs.criterion_id
                    WHERE acs.assessment_id = NEW.id
                      AND rc.rubric_version = NEW.rubric_version
                      AND rc.skill = v_skill;

                IF v_task_count <> 1 OR v_chosen_task IS NULL THEN
                    RAISE EXCEPTION USING ERRCODE = '23514',
                        MESSAGE = 'Rubric criteria incomplete or mixed tasks on publication';
                END IF;

                SELECT COUNT(*)::INTEGER INTO v_expected_criteria
                    FROM rubric_criteria rc
                    WHERE rc.rubric_version = NEW.rubric_version
                      AND rc.skill = v_skill
                      AND rc.task_code = v_chosen_task;

                SELECT COUNT(*)::INTEGER, AVG(acs.score)
                    INTO v_actual_criteria, v_avg
                    FROM assessment_criterion_scores acs
                    JOIN rubric_criteria rc ON rc.id = acs.criterion_id
                    WHERE acs.assessment_id = NEW.id
                      AND rc.rubric_version = NEW.rubric_version
                      AND rc.skill = v_skill
                      AND rc.task_code = v_chosen_task;

                IF v_actual_criteria <> v_expected_criteria OR v_expected_criteria = 0 THEN
                    RAISE EXCEPTION USING ERRCODE = '23514',
                        MESSAGE = 'Rubric criteria incomplete on publication';
                END IF;

                IF v_rule = 'mean_integer' THEN
                    v_expected_score := ROUND(v_avg);
                ELSIF v_rule = 'mean_half_band' THEN
                    v_expected_score := ROUND(v_avg * 2) / 2.0;
                ELSE
                    v_expected_score := ROUND(v_avg, 2);
                END IF;

                SELECT s.score INTO STRICT v_stored_score
                    FROM assessment_scores s
                    WHERE s.assessment_id = NEW.id
                      AND s.skill = v_skill;

                IF ROUND(v_stored_score * 100)::BIGINT <> ROUND(v_expected_score * 100)::BIGINT THEN
                    RAISE EXCEPTION USING ERRCODE = '23514',
                        MESSAGE = 'Assessment skill score does not match rubric criterion aggregate';
                END IF;
            END LOOP;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assessment_rubric_publication_guard
    BEFORE UPDATE ON assessments
    FOR EACH ROW EXECUTE FUNCTION guard_assessment_rubric_publication();

-- ============================================================================
-- 2. Billing, Payment Orders & Webhook Evidence Deep Invariants
-- ============================================================================

CREATE FUNCTION guard_payment_order_lifecycle() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_enrollment_status TEXT;
    v_payment RECORD;
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT status INTO STRICT v_enrollment_status
            FROM enrollments
            WHERE id = NEW.enrollment_id
            FOR SHARE;
        IF v_enrollment_status = 'closed' THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Payment order cannot be created for a closed enrollment';
        END IF;
        IF NEW.status <> 'pending' OR NEW.version <> 1 THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'New payment order must start in pending status with version 1';
        END IF;
        RETURN NEW;
    END IF;

    IF (
        NEW.id, NEW.enrollment_id, NEW.created_by, NEW.provider, NEW.order_code,
        NEW.bank_bin, NEW.account_number, NEW.account_name, NEW.amount_vnd,
        NEW.credit_units, NEW.expires_at, NEW.created_at
    ) IS DISTINCT FROM (
        OLD.id, OLD.enrollment_id, OLD.created_by, OLD.provider, OLD.order_code,
        OLD.bank_bin, OLD.account_number, OLD.account_name, OLD.amount_vnd,
        OLD.credit_units, OLD.expires_at, OLD.created_at
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Payment order snapshot fields are immutable';
    END IF;

    IF NEW.version <> OLD.version + 1 THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Payment order version must increment sequentially';
    END IF;

    IF OLD.status <> 'pending' OR NEW.status NOT IN ('paid', 'cancelled', 'expired') THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Invalid payment order status transition';
    END IF;

    IF NEW.status = 'paid' THEN
        SELECT enrollment_id, status, amount_vnd, credit_units
            INTO STRICT v_payment
            FROM payment_records
            WHERE id = NEW.payment_id
            FOR SHARE;
        IF v_payment.status <> 'confirmed'
            OR v_payment.enrollment_id <> NEW.enrollment_id
            OR v_payment.amount_vnd <> NEW.amount_vnd
            OR v_payment.credit_units <> NEW.credit_units THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Paid payment order requires matching confirmed payment record';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER payment_order_lifecycle_guard
    BEFORE INSERT OR UPDATE ON payment_orders
    FOR EACH ROW EXECUTE FUNCTION guard_payment_order_lifecycle();

CREATE FUNCTION guard_payment_webhook_event_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_payment_status TEXT;
BEGIN
    IF (
        NEW.id, NEW.provider, NEW.account_number, NEW.provider_tx_id,
        NEW.amount_vnd, NEW.transfer_content, NEW.occurred_at,
        NEW.raw_payload, NEW.verification_mode, NEW.received_at
    ) IS DISTINCT FROM (
        OLD.id, OLD.provider, OLD.account_number, OLD.provider_tx_id,
        OLD.amount_vnd, OLD.transfer_content, OLD.occurred_at,
        OLD.raw_payload, OLD.verification_mode, OLD.received_at
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Webhook raw evidence fields are immutable';
    END IF;

    IF NEW.version <> OLD.version + 1 THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Webhook event version must increment sequentially';
    END IF;

    IF NOT (
        (OLD.status = 'received' AND NEW.status IN ('matched', 'needs_review', 'reconciled', 'ignored'))
        OR (OLD.status = 'needs_review' AND NEW.status IN ('reconciled', 'ignored'))
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Invalid webhook event status transition or completed evidence is immutable';
    END IF;

    IF NEW.status IN ('matched', 'reconciled') THEN
        SELECT status INTO STRICT v_payment_status
            FROM payment_records
            WHERE id = NEW.payment_id
            FOR SHARE;
        IF v_payment_status <> 'confirmed' THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Matched or reconciled webhook event requires confirmed payment record';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER payment_webhook_event_immutable_guard
    BEFORE UPDATE ON payment_webhook_events
    FOR EACH ROW EXECUTE FUNCTION guard_payment_webhook_event_immutable();

CREATE FUNCTION guard_payment_record_order_snapshot() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status = 'confirmed' AND (
        NEW.enrollment_id, NEW.amount_vnd, NEW.credit_units, NEW.method,
        NEW.reference, NEW.status, NEW.confirmation_source,
        NEW.confirmed_by, NEW.confirmed_at
    ) IS DISTINCT FROM (
        OLD.enrollment_id, OLD.amount_vnd, OLD.credit_units, OLD.method,
        OLD.reference, OLD.status, OLD.confirmation_source,
        OLD.confirmed_by, OLD.confirmed_at
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Confirmed payment record is immutable';
    END IF;

    IF EXISTS (SELECT 1 FROM payment_orders WHERE payment_id = OLD.id) AND (
        NEW.enrollment_id, NEW.amount_vnd, NEW.credit_units, NEW.reference, NEW.method
    ) IS DISTINCT FROM (
        OLD.enrollment_id, OLD.amount_vnd, OLD.credit_units, OLD.reference, OLD.method
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Order-linked payment snapshot is immutable';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER payment_record_order_snapshot_guard
    BEFORE UPDATE ON payment_records
    FOR EACH ROW EXECUTE FUNCTION guard_payment_record_order_snapshot();

-- ============================================================================
-- 3. Refunds & Credit Lots Deep Invariants
-- ============================================================================

CREATE FUNCTION guard_payment_credit_lot_update() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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

    IF NEW.refunded_units < OLD.refunded_units THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Credit lot refunded_units cannot decrease';
    END IF;

    IF (NEW.remaining_units + NEW.held_units + NEW.refunded_units)
        <> (OLD.remaining_units + OLD.held_units + OLD.refunded_units) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Credit lot unit conservation violated';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER payment_credit_lot_update_guard
    BEFORE UPDATE ON payment_credit_lots
    FOR EACH ROW EXECUTE FUNCTION guard_payment_credit_lot_update();

CREATE FUNCTION guard_refund_request_lifecycle() RETURNS TRIGGER LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    v_available BIGINT;
BEGIN
    PERFORM id FROM enrollments WHERE id = NEW.enrollment_id FOR UPDATE;

    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'pending' OR NEW.version <> 1 THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'New refund request must start in pending status with version 1';
        END IF;
        SELECT COALESCE(SUM(available_delta), 0) INTO v_available
            FROM credit_entries
            WHERE enrollment_id = NEW.enrollment_id;
        IF v_available < NEW.units THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Refund request requires sufficient available credit';
        END IF;
        RETURN NEW;
    END IF;

    IF (
        NEW.id, NEW.enrollment_id, NEW.requested_by, NEW.units,
        NEW.amount_vnd, NEW.reason, NEW.created_at
    ) IS DISTINCT FROM (
        OLD.id, OLD.enrollment_id, OLD.requested_by, OLD.units,
        OLD.amount_vnd, OLD.reason, OLD.created_at
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refund request snapshot fields are immutable';
    END IF;

    IF NEW.version <> OLD.version + 1 THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refund request version must increment sequentially';
    END IF;

    IF NOT (
        (OLD.status = 'pending' AND NEW.status IN ('approved', 'reconciliation_required', 'rejected', 'cancelled'))
        OR (OLD.status = 'approved' AND NEW.status IN ('paid', 'reconciliation_required', 'rejected', 'cancelled'))
        OR (OLD.status = 'reconciliation_required' AND NEW.status IN ('approved', 'paid', 'rejected', 'cancelled'))
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Invalid refund request status transition or terminal refund is immutable';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER refund_request_lifecycle_guard
    BEFORE INSERT OR UPDATE ON refund_requests
    FOR EACH ROW EXECUTE FUNCTION guard_refund_request_lifecycle();

CREATE OR REPLACE FUNCTION guard_refund_allocation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_refund RECORD;
    v_lot RECORD;
    v_allocated_units INTEGER;
    v_allocated_amount BIGINT;
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refund allocations are immutable';
    END IF;

    SELECT enrollment_id, status, units, amount_vnd INTO STRICT v_refund
        FROM refund_requests
        WHERE id = NEW.refund_id
        FOR SHARE;
    SELECT enrollment_id, lot_source INTO STRICT v_lot
        FROM payment_credit_lots
        WHERE id = NEW.lot_id
        FOR SHARE;

    IF v_refund.enrollment_id <> v_lot.enrollment_id THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refund allocation lot must belong to the refund enrollment';
    END IF;
    IF v_refund.status <> 'pending' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refund allocation requires a pending refund request';
    END IF;
    IF v_lot.lot_source <> 'confirmed_payment' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refund allocation cannot use an unreconciled legacy credit lot';
    END IF;

    SELECT COALESCE(SUM(units), 0)::INTEGER, COALESCE(SUM(amount_vnd), 0)::BIGINT
        INTO v_allocated_units, v_allocated_amount
        FROM refund_request_allocations
        WHERE refund_id = NEW.refund_id;

    IF v_allocated_units + NEW.units > v_refund.units
        OR v_allocated_amount + NEW.amount_vnd > v_refund.amount_vnd THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refund allocation exceeds refund request units or amount';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER refund_allocation_scope_guard ON refund_request_allocations;
CREATE TRIGGER refund_allocation_scope_guard
    BEFORE INSERT OR UPDATE OR DELETE ON refund_request_allocations
    FOR EACH ROW EXECUTE FUNCTION guard_refund_allocation();

CREATE OR REPLACE FUNCTION guard_credit_movement() RETURNS TRIGGER LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    enrollment UUID;
    source_status TEXT;
    refund_units INTEGER;
    refund_amount BIGINT;
    allocated_units INTEGER;
    allocated_amount BIGINT;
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
    END IF;
    RETURN NEW;
END;
$$;

-- ============================================================================
-- 4. Per-Enrollment AI Consents, AI Proposal Decision Lock & Worker Leases
-- ============================================================================

CREATE TABLE ai_consents (
    enrollment_id UUID PRIMARY KEY REFERENCES enrollments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users(id),
    allowed BOOLEAN NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    updated_by UUID NOT NULL REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE FUNCTION guard_ai_consent_integrity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_enrollment_student UUID;
BEGIN
    SELECT student_id INTO STRICT v_enrollment_student
        FROM enrollments
        WHERE id = NEW.enrollment_id
        FOR SHARE;

    IF NEW.student_id IS DISTINCT FROM v_enrollment_student THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'AI consent student_id must match enrollment student_id';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.version <> 1 THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Initial AI consent version must be 1';
        END IF;
    ELSE
        IF NEW.enrollment_id IS DISTINCT FROM OLD.enrollment_id
            OR NEW.student_id IS DISTINCT FROM OLD.student_id
            OR NEW.version <> OLD.version + 1 THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'AI consent identity is immutable and version must increment sequentially';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_consents_integrity_guard
    BEFORE INSERT OR UPDATE ON ai_consents
    FOR EACH ROW EXECUTE FUNCTION guard_ai_consent_integrity();

CREATE FUNCTION guard_ai_proposal_decision_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = '23514',
        MESSAGE = 'AI proposal decisions are immutable';
END;
$$;

CREATE TRIGGER ai_proposal_decisions_immutable_guard
    BEFORE UPDATE OR DELETE ON ai_proposal_decisions
    FOR EACH ROW EXECUTE FUNCTION guard_ai_proposal_decision_immutable();

ALTER TABLE ai_proposal_decisions
    ADD CONSTRAINT ai_proposal_decisions_job_unique UNIQUE (job_id);

ALTER TABLE ai_jobs
    ADD COLUMN lease_token UUID,
    ADD COLUMN lease_until TIMESTAMPTZ,
    ADD CONSTRAINT ai_jobs_attempt_count_max_chk CHECK (attempt_count BETWEEN 0 AND 2);

CREATE INDEX ai_jobs_lease_idx
    ON ai_jobs(status, lease_until, created_at)
    WHERE status IN ('queued', 'running');

ALTER TABLE ai_practice_attempts
    ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count BETWEEN 0 AND 2),
    ADD COLUMN lease_token UUID,
    ADD COLUMN lease_until TIMESTAMPTZ;

CREATE INDEX ai_practice_attempts_lease_idx
    ON ai_practice_attempts(status, lease_until, created_at)
    WHERE status IN ('queued', 'running');

GRANT SELECT ON ai_consents TO app_reader;
GRANT INSERT, UPDATE ON ai_consents TO app_writer;

REVOKE ALL ON FUNCTION
    guard_assessment_criterion_score_immutable(),
    guard_assessment_rubric_publication(),
    guard_payment_order_lifecycle(),
    guard_payment_webhook_event_immutable(),
    guard_payment_record_order_snapshot(),
    guard_payment_credit_lot_update(),
    guard_refund_request_lifecycle(),
    guard_refund_allocation(),
    guard_credit_movement(),
    guard_ai_consent_integrity(),
    guard_ai_proposal_decision_immutable()
    FROM PUBLIC;
