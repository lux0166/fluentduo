-- Cache responses may be discarded after their replay window. Business ledgers
-- and audit events retain their append-only privileges.
GRANT DELETE ON idempotency_records TO app_writer;
