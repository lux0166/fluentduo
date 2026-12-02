-- F11: Promo vouchers, voucher redemptions, referral codes/rewards, payment gateways, and PDF invoices.

CREATE TABLE promo_vouchers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT UNIQUE NOT NULL
        CHECK (code = UPPER(BTRIM(code)) AND LENGTH(BTRIM(code)) BETWEEN 2 AND 40 AND code ~ '^[A-Z0-9_-]+$'),
    discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'fixed_vnd')),
    discount_value INTEGER NOT NULL CHECK (discount_value > 0),
    max_discount_vnd INTEGER NULL CHECK (max_discount_vnd IS NULL OR max_discount_vnd > 0),
    min_order_vnd INTEGER NOT NULL DEFAULT 0 CHECK (min_order_vnd >= 0),
    max_uses INTEGER NULL CHECK (max_uses IS NULL OR max_uses > 0),
    used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    valid_from TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    valid_until TIMESTAMPTZ NULL,
    course_id UUID NULL REFERENCES courses(id),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_by UUID NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (discount_type <> 'percent' OR discount_value BETWEEN 1 AND 100),
    CHECK (max_uses IS NULL OR used_count <= max_uses),
    CHECK (valid_until IS NULL OR valid_until > valid_from)
);
CREATE INDEX promo_vouchers_active_created_idx
    ON promo_vouchers(active, created_at DESC, id DESC);

CREATE TABLE voucher_redemptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voucher_id UUID NOT NULL REFERENCES promo_vouchers(id),
    order_id UUID UNIQUE NOT NULL REFERENCES payment_orders(id),
    student_id UUID NOT NULL REFERENCES users(id),
    discount_vnd INTEGER NOT NULL CHECK (discount_vnd >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX voucher_redemptions_voucher_created_idx
    ON voucher_redemptions(voucher_id, created_at DESC, id DESC);
CREATE INDEX voucher_redemptions_student_created_idx
    ON voucher_redemptions(student_id, created_at DESC, id DESC);

CREATE TABLE referral_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID UNIQUE NOT NULL REFERENCES users(id),
    code TEXT UNIQUE NOT NULL
        CHECK (code = UPPER(BTRIM(code)) AND LENGTH(BTRIM(code)) BETWEEN 4 AND 32 AND code ~ '^[A-Z0-9_-]+$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE referral_rewards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    referral_code_id UUID NOT NULL REFERENCES referral_codes(id),
    referrer_student_id UUID NOT NULL REFERENCES users(id),
    referred_student_id UUID UNIQUE NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'rewarded', 'cancelled')),
    reward_voucher_id UUID NULL REFERENCES promo_vouchers(id),
    reward_credit_units INTEGER NOT NULL DEFAULT 1 CHECK (reward_credit_units >= 0),
    qualifying_order_id UUID NULL REFERENCES payment_orders(id),
    qualifying_payment_id UUID NULL REFERENCES payment_records(id),
    rewarded_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (referrer_student_id <> referred_student_id),
    CHECK (
        (status = 'rewarded' AND rewarded_at IS NOT NULL)
        OR (status <> 'rewarded' AND rewarded_at IS NULL)
    )
);
CREATE INDEX referral_rewards_referrer_idx
    ON referral_rewards(referrer_student_id, created_at DESC, id DESC);

CREATE TABLE payment_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number TEXT UNIQUE NOT NULL CHECK (LENGTH(BTRIM(invoice_number)) BETWEEN 4 AND 64),
    payment_id UUID UNIQUE NOT NULL REFERENCES payment_records(id),
    buyer_name TEXT NOT NULL CHECK (LENGTH(BTRIM(buyer_name)) BETWEEN 1 AND 200),
    buyer_tax_id TEXT NULL,
    buyer_address TEXT NULL,
    r2_pdf_key TEXT NULL,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE payment_orders
    ADD COLUMN IF NOT EXISTS voucher_code TEXT NULL,
    ADD COLUMN IF NOT EXISTS discount_vnd INTEGER NOT NULL DEFAULT 0 CHECK (discount_vnd >= 0),
    ADD COLUMN IF NOT EXISTS gateway_provider TEXT NOT NULL DEFAULT 'vietqr_sepay'
        CHECK (gateway_provider IN ('vietqr_sepay', 'vietqr_sandbox', 'vnpay', 'momo', 'stripe')),
    ADD COLUMN IF NOT EXISTS checkout_url TEXT NULL;

GRANT SELECT ON promo_vouchers, voucher_redemptions, referral_codes, referral_rewards, payment_invoices TO app_reader;
GRANT SELECT, INSERT, UPDATE ON promo_vouchers, voucher_redemptions, referral_codes, referral_rewards, payment_invoices TO app_writer;
