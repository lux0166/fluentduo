CREATE TABLE payment_records (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    amount_vnd BIGINT NOT NULL CHECK (amount_vnd > 0),
    credit_units INTEGER NOT NULL CHECK (credit_units > 0),
    method TEXT NOT NULL CHECK (method IN ('cash', 'bank_transfer')),
    reference TEXT NOT NULL UNIQUE CHECK (LENGTH(BTRIM(reference)) > 0),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'voided')),
    confirmed_by UUID REFERENCES users(id),
    confirmed_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (id, enrollment_id),
    CHECK ((status = 'confirmed' AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
        OR (status <> 'confirmed' AND confirmed_by IS NULL AND confirmed_at IS NULL))
);
CREATE INDEX payment_records_enrollment_idx ON payment_records(enrollment_id, created_at, id);

CREATE TABLE credit_entries (
    id UUID PRIMARY KEY,
    enrollment_id UUID NOT NULL REFERENCES enrollments(id),
    lesson_id UUID,
    payment_id UUID UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('grant', 'reserve', 'release', 'consume')),
    available_delta INTEGER NOT NULL,
    reserved_delta INTEGER NOT NULL,
    consumed_delta INTEGER NOT NULL,
    actor_id UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (lesson_id, enrollment_id) REFERENCES lessons(id, enrollment_id),
    FOREIGN KEY (payment_id, enrollment_id) REFERENCES payment_records(id, enrollment_id),
    CHECK (
        (kind = 'grant' AND payment_id IS NOT NULL AND lesson_id IS NULL
            AND available_delta > 0 AND reserved_delta = 0 AND consumed_delta = 0)
        OR (kind = 'reserve' AND lesson_id IS NOT NULL AND payment_id IS NULL
            AND available_delta = -1 AND reserved_delta = 1 AND consumed_delta = 0)
        OR (kind = 'release' AND lesson_id IS NOT NULL AND payment_id IS NULL
            AND available_delta = 1 AND reserved_delta = -1 AND consumed_delta = 0)
        OR (kind = 'consume' AND lesson_id IS NOT NULL AND payment_id IS NULL
            AND available_delta = 0 AND reserved_delta = -1 AND consumed_delta = 1)
    )
);
CREATE UNIQUE INDEX credit_one_reserve_idx
    ON credit_entries(lesson_id) WHERE kind = 'reserve';
CREATE UNIQUE INDEX credit_one_settlement_idx
    ON credit_entries(lesson_id) WHERE kind IN ('release', 'consume');
CREATE INDEX credit_enrollment_idx ON credit_entries(enrollment_id, created_at, id);

GRANT SELECT ON payment_records, credit_entries TO app_reader;
GRANT INSERT, UPDATE ON payment_records TO app_writer;
GRANT INSERT ON credit_entries TO app_writer;
