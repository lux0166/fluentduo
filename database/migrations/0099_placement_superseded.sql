-- A withdrawn preview or blind rating is neither a score nor a provider failure.
ALTER TABLE placement_jobs DROP CONSTRAINT placement_jobs_state_check;
ALTER TABLE placement_jobs ADD CONSTRAINT placement_jobs_state_check CHECK (
    state IN ('pending','running','retryable','done','failed')
    OR (state='superseded' AND last_error_code IS NOT DISTINCT FROM 'STALE'
        AND lease_token IS NULL AND lease_until IS NULL
        AND kind IN ('stage1_preview','rate_reading_before','rate_reading_after','rate_speaking_after'))
);
UPDATE placement_jobs SET state='superseded', lease_token=NULL, lease_until=NULL
WHERE state='failed' AND last_error_code='STALE'
  AND kind IN ('stage1_preview','rate_reading_before','rate_reading_after','rate_speaking_after');
