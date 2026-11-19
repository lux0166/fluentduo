ALTER TABLE payment_records
    ADD COLUMN confirmation_source TEXT NOT NULL DEFAULT 'manual_admin'
    CHECK (confirmation_source IN ('manual_admin', 'webhook_auto', 'reconcile_admin'));

DO $$
DECLARE
    constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'payment_records'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%confirmed_by%'
    LOOP
        EXECUTE format('ALTER TABLE payment_records DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END;
$$;

ALTER TABLE payment_records
    ADD CONSTRAINT payment_records_confirmation_check CHECK (
        (
            status = 'confirmed'
            AND confirmed_at IS NOT NULL
            AND (confirmed_by IS NOT NULL OR confirmation_source = 'webhook_auto')
        )
        OR (
            status <> 'confirmed'
            AND confirmed_by IS NULL
            AND confirmed_at IS NULL
            AND confirmation_source = 'manual_admin'
        )
    );

CREATE TABLE payment_orders (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    created_by UUID NOT NULL REFERENCES users(id),
    provider TEXT NOT NULL CHECK (LENGTH(BTRIM(provider)) BETWEEN 1 AND 64),
    order_code TEXT NOT NULL UNIQUE CHECK (LENGTH(BTRIM(order_code)) BETWEEN 4 AND 64),
    bank_bin TEXT NOT NULL CHECK (bank_bin ~ '^\d{6}$'),
    account_number TEXT NOT NULL CHECK (account_number ~ '^[A-Z0-9]{6,24}$'),
    account_name TEXT NOT NULL CHECK (LENGTH(BTRIM(account_name)) BETWEEN 1 AND 120),
    amount_vnd BIGINT NOT NULL CHECK (amount_vnd > 0),
    credit_units INTEGER NOT NULL CHECK (credit_units > 0),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'paid', 'expired', 'cancelled')),
    payment_id UUID UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    paid_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (payment_id, enrollment_id) REFERENCES payment_records(id, enrollment_id),
    CHECK (expires_at > created_at),
    CHECK (
        (status = 'paid' AND payment_id IS NOT NULL AND paid_at IS NOT NULL)
        OR (status <> 'paid' AND payment_id IS NULL AND paid_at IS NULL)
    ),
    CHECK (
        (status = 'cancelled' AND cancelled_at IS NOT NULL)
        OR (status <> 'cancelled' AND cancelled_at IS NULL)
    )
);
CREATE INDEX payment_orders_enrollment_idx
    ON payment_orders(enrollment_id, created_at DESC, id DESC);
CREATE INDEX payment_orders_pending_expiry_idx
    ON payment_orders(expires_at) WHERE status = 'pending';

CREATE TABLE payment_webhook_events (
    id UUID PRIMARY KEY,
    provider TEXT NOT NULL CHECK (LENGTH(BTRIM(provider)) BETWEEN 1 AND 64),
    account_number TEXT NOT NULL CHECK (LENGTH(BTRIM(account_number)) BETWEEN 1 AND 64),
    provider_tx_id TEXT NOT NULL CHECK (LENGTH(BTRIM(provider_tx_id)) BETWEEN 1 AND 128),
    amount_vnd BIGINT NOT NULL CHECK (amount_vnd > 0),
    transfer_content TEXT NOT NULL DEFAULT '' CHECK (LENGTH(transfer_content) <= 1000),
    occurred_at TIMESTAMPTZ NOT NULL,
    raw_payload JSONB NOT NULL DEFAULT '{}'::JSONB,
    status TEXT NOT NULL DEFAULT 'received'
        CHECK (status IN ('received', 'matched', 'needs_review', 'reconciled', 'ignored')),
    verification_mode TEXT NOT NULL DEFAULT 'sandbox_fixture'
        CHECK (verification_mode IN ('live_hmac', 'sandbox_fixture')),
    exception_code TEXT CHECK (exception_code IS NULL OR LENGTH(BTRIM(exception_code)) BETWEEN 1 AND 64),
    order_id UUID REFERENCES payment_orders(id),
    payment_id UUID UNIQUE REFERENCES payment_records(id),
    reconciled_by UUID REFERENCES users(id),
    reconciled_at TIMESTAMPTZ,
    reconciliation_note TEXT,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (provider, account_number, provider_tx_id),
    CHECK (
        (status = 'reconciled' AND reconciled_by IS NOT NULL AND reconciled_at IS NOT NULL AND payment_id IS NOT NULL)
        OR (status = 'ignored' AND reconciled_by IS NOT NULL AND reconciled_at IS NOT NULL AND payment_id IS NULL)
        OR (status IN ('received', 'matched', 'needs_review') AND reconciled_by IS NULL AND reconciled_at IS NULL)
    ),
    CHECK (status <> 'matched' OR payment_id IS NOT NULL)
);
CREATE INDEX payment_webhook_events_queue_idx
    ON payment_webhook_events(status, received_at DESC, id DESC);
CREATE INDEX payment_webhook_events_order_idx
    ON payment_webhook_events(order_id) WHERE order_id IS NOT NULL;

GRANT SELECT ON payment_orders, payment_webhook_events TO app_reader;
GRANT INSERT, UPDATE ON payment_orders, payment_webhook_events TO app_writer;
