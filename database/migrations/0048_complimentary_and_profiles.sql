-- Sprint 5: complimentary 0 VND grants, teacher profile metadata/rate, structured student goals

DO $$
DECLARE
    constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'payment_records'::regclass
          AND contype = 'c'
          AND (
              pg_get_constraintdef(oid) LIKE '%amount_vnd%'
              OR pg_get_constraintdef(oid) LIKE '%method%'
          )
    LOOP
        EXECUTE format('ALTER TABLE payment_records DROP CONSTRAINT %I', constraint_name);
    END LOOP;

    FOR constraint_name IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'payment_credit_lots'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%amount_vnd%'
    LOOP
        EXECUTE format('ALTER TABLE payment_credit_lots DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END $$;

ALTER TABLE payment_records
    ADD CONSTRAINT payment_records_method_check
        CHECK (method IN ('cash', 'bank_transfer', 'complimentary')),
    ADD CONSTRAINT payment_records_amount_vnd_check
        CHECK (
            (method = 'complimentary' AND amount_vnd = 0)
            OR (method <> 'complimentary' AND amount_vnd > 0)
        );

ALTER TABLE payment_credit_lots
    ADD CONSTRAINT payment_credit_lots_amount_vnd_check
        CHECK (amount_vnd >= 0);

ALTER TABLE teacher_profiles
    ADD COLUMN specialties TEXT NOT NULL DEFAULT '' CHECK (LENGTH(specialties) <= 500),
    ADD COLUMN experience_years INTEGER NOT NULL DEFAULT 0 CHECK (experience_years BETWEEN 0 AND 60),
    ADD COLUMN profile_url TEXT CHECK (profile_url IS NULL OR LENGTH(profile_url) <= 2048),
    ADD COLUMN hourly_rate_vnd BIGINT CHECK (hourly_rate_vnd IS NULL OR hourly_rate_vnd >= 0);

ALTER TABLE student_profiles
    ADD COLUMN cefr_target TEXT CHECK (cefr_target IS NULL OR cefr_target IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    ADD COLUMN target_deadline DATE,
    ADD COLUMN preferred_skills TEXT[] NOT NULL DEFAULT '{}'::TEXT[]
        CHECK (preferred_skills <@ ARRAY['speaking', 'listening', 'reading', 'writing', 'vocabulary']::TEXT[]);
