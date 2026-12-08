-- BUG-09: Track voucher redemption release when a pending payment order is cancelled or expires
-- without needing DELETE privilege on voucher_redemptions (app_writer only holds SELECT/INSERT/UPDATE).

ALTER TABLE voucher_redemptions
    ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS voucher_redemptions_unreleased_order_idx
    ON voucher_redemptions(order_id)
    WHERE released_at IS NULL;
