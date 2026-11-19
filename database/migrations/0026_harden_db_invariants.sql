-- Close residual DB-layer invariant gaps on published assessment scores,
-- direct published assessment inserts, webhook event inserts, credit lot transitions,
-- refund approval/payout prerequisites, and AI proposal decision/job locks.

-- ============================================================================
-- 1. Published Assessment & Skill Score Immutability + Draft-Only Insert
-- ============================================================================

CREATE FUNCTION guard_assessment_score_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_parent_status TEXT;
BEGIN
    SELECT a.status INTO STRICT v_parent_status
        FROM assessments a
        WHERE a.id = COALESCE(NEW.assessment_id, OLD.assessment_id)
        FOR UPDATE;

    IF v_parent_status <> 'draft' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Published assessment scores are immutable';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' AND (
        NEW.assessment_id IS DISTINCT FROM OLD.assessment_id
        OR NEW.skill IS DISTINCT FROM OLD.skill
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Assessment skill score identity is immutable';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assessment_scores_immutable_guard
    BEFORE INSERT OR UPDATE OR DELETE ON assessment_scores
    FOR EACH ROW EXECUTE FUNCTION guard_assessment_score_immutable();

CREATE OR REPLACE FUNCTION guard_assessment_rubric_publication() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'draft' THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'New assessment must start in draft status';
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.status = 'published' AND NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Published assessment is immutable';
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

DROP TRIGGER assessment_rubric_publication_guard ON assessments;
CREATE TRIGGER assessment_rubric_publication_guard
    BEFORE INSERT OR UPDATE ON assessments
    FOR EACH ROW EXECUTE FUNCTION guard_assessment_rubric_publication();

-- ============================================================================
-- 2. Webhook Initial State, Credit Lot Transitions & Refund Hold Prerequisites
-- ============================================================================

CREATE OR REPLACE FUNCTION guard_payment_webhook_event_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_payment_status TEXT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'received' OR NEW.version <> 1 THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'New webhook event must start in received status with version 1';
        END IF;
        RETURN NEW;
    END IF;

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

DROP TRIGGER payment_webhook_event_immutable_guard ON payment_webhook_events;
CREATE TRIGGER payment_webhook_event_immutable_guard
    BEFORE INSERT OR UPDATE ON payment_webhook_events
    FOR EACH ROW EXECUTE FUNCTION guard_payment_webhook_event_immutable();

CREATE OR REPLACE FUNCTION guard_payment_credit_lot() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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
    IF NEW.lot_source = 'legacy_unreconciled' AND (NEW.held_units > 0 OR NEW.refunded_units > 0) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Unreconciled legacy credit lot cannot hold or refund units';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION guard_payment_credit_lot_update() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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

    IF NEW.lot_source = 'legacy_unreconciled' AND (NEW.held_units > 0 OR NEW.refunded_units > 0) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Unreconciled legacy credit lot cannot hold or refund units';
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

    IF NEW.refunded_units > OLD.refunded_units AND (
        NEW.remaining_units <> OLD.remaining_units
        OR (OLD.held_units - NEW.held_units) <> (NEW.refunded_units - OLD.refunded_units)
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Refunded credit lot units must settle from held units';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION guard_refund_request_lifecycle() RETURNS TRIGGER LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    v_available BIGINT;
    v_allocated_units INTEGER;
    v_allocated_amount BIGINT;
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

    IF NEW.status IN ('approved', 'reconciliation_required', 'paid') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM credit_movements
            WHERE refund_id = NEW.id
              AND refund_action = 'hold'
        ) THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Refund approval or payout requires an active credit hold';
        END IF;
        SELECT COALESCE(SUM(units), 0)::INTEGER, COALESCE(SUM(amount_vnd), 0)::BIGINT
            INTO v_allocated_units, v_allocated_amount
            FROM refund_request_allocations
            WHERE refund_id = NEW.id;
        IF v_allocated_units <> NEW.units OR v_allocated_amount <> NEW.amount_vnd THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Refund approval or payout requires matching lot allocations';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. AI Proposal Decision Preconditions & Decided AI Job Immutability
-- ============================================================================

CREATE FUNCTION guard_ai_proposal_decision_insert() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_job RECORD;
BEGIN
    SELECT status, output_payload INTO STRICT v_job
        FROM ai_jobs
        WHERE id = NEW.job_id
        FOR SHARE;

    IF v_job.status <> 'succeeded' OR v_job.output_payload IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'AI proposal decision requires a succeeded AI job with output';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_proposal_decisions_insert_guard
    BEFORE INSERT ON ai_proposal_decisions
    FOR EACH ROW EXECUTE FUNCTION guard_ai_proposal_decision_insert();

CREATE FUNCTION guard_decided_ai_job_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM ai_proposal_decisions WHERE job_id = OLD.id)
        AND NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Decided AI job is immutable';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_jobs_decided_immutable_guard
    BEFORE UPDATE ON ai_jobs
    FOR EACH ROW EXECUTE FUNCTION guard_decided_ai_job_immutable();

REVOKE ALL ON FUNCTION
    guard_assessment_score_immutable(),
    guard_assessment_rubric_publication(),
    guard_payment_webhook_event_immutable(),
    guard_payment_credit_lot(),
    guard_payment_credit_lot_update(),
    guard_refund_request_lifecycle(),
    guard_ai_proposal_decision_insert(),
    guard_decided_ai_job_immutable()
    FROM PUBLIC;
